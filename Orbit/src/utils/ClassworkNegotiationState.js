import { v4 as uuidv4 } from 'uuid';
import { DateTime } from 'luxon';
import { getWallClockTime } from '../wallClock.js';

export class ClassworkNegotiationState {
  constructor(weekId, myPeerId, onStateChange, requestSyncFromPeer) {
    this.myPeerId = myPeerId;
    this.onStateChange = onStateChange;
    this.requestSyncFromPeer = requestSyncFromPeer; // callback to request sync

    // Event Sourcing
    this.vectorClock = { [myPeerId]: 0 }; // map of peerId -> integer
    this.processedEventIds = new Set();
    this.eventLog = [];

    // Shared State
    this.state = {
      weekId: weekId,
      timetable: {}, // { day: ["Math", "Physics"] }
      availability: {}, // { userId: ["monday", "tuesday"] }
      assignments: {}, // { day: { subject: userId } }
      swapRequests: [],
      votes: { finalize: [] },
      finalized: false,
      chat: [],
      eventLog: [] // Public event log for UI
    };
  }

  // Gets Luxon DateTime from wall clock
  async getWallClockLuxon() {
    const wallTime = await getWallClockTime(); // { hours, minutes, timezone }
    if (!wallTime) return DateTime.now().toISO(); // fallback

    // Construct DateTime in the given timezone using the current date but wall clock time
    // Note: Since we don't have year/month/day from getWallClockTime typically, 
    // we use the local machine's current date and set the hours/minutes.
    // However, the spec says "last-write-wins using Luxon wall clock timestamp... as tiebreaker".
    // We'll generate an ISO string.
    return DateTime.now().setZone(wallTime.timezone || 'local').set({
      hour: wallTime.hours,
      minute: wallTime.minutes
    }).toISO();
  }

  // Create an event payload wrapper
  async createEvent(type, payload) {
    this.vectorClock[this.myPeerId] = (this.vectorClock[this.myPeerId] || 0) + 1;
    return {
      eventId: uuidv4(),
      type,
      payload,
      fromPeer: this.myPeerId,
      vectorClock: { ...this.vectorClock },
      timestamp: await this.getWallClockLuxon() // For LWW tiebreakers
    };
  }

  // Apply an event to local state
  applyEvent(event, isLocal = false) {
    if (this.processedEventIds.has(event.eventId)) {
      return false; // Idempotency check: already processed
    }

    // Vector clock check for remote events
    if (!isLocal) {
      const remoteClock = event.vectorClock[event.fromPeer] || 0;
      const localKnowledgeOfRemote = this.vectorClock[event.fromPeer] || 0;

      if (remoteClock > localKnowledgeOfRemote + 1) {
        // Gap detected, request full resync from sender
        if (this.requestSyncFromPeer) {
          this.requestSyncFromPeer(event.fromPeer);
        }
        return false; // Don't apply yet, wait for sync
      }

      // Update our vector clock
      this.vectorClock[event.fromPeer] = Math.max(localKnowledgeOfRemote, remoteClock);
    }

    this.processedEventIds.add(event.eventId);
    this.eventLog.push(event);

    // Update public event log for UI
    this.state.eventLog.push({
      id: event.eventId,
      type: event.type,
      from: event.fromPeer,
      time: event.timestamp
    });

    // Mutate state based on event type
    switch (event.type) {
      case 'EDIT_TIMETABLE': {
        const { day, subjects } = event.payload;
        // Last write wins tiebreaker handled by relying on event order if vector clocks align
        // But for strict LWW, we could store metadata. For now, strict apply since events are ordered.
        this.state.timetable[day] = subjects;
        break;
      }
      case 'UPDATE_AVAILABILITY': {
        const { userId, days } = event.payload;
        this.state.availability[userId] = days;
        break;
      }
      case 'AUTO_ASSIGN': {
        this.state.assignments = event.payload.assignments;
        break;
      }
      case 'PROPOSE_SWAP': {
        this.state.swapRequests.push(event.payload);
        break;
      }
      case 'SWAP_CONFIRMED': {
        const { swapRequestId } = event.payload;
        const swap = this.state.swapRequests.find(s => s.id === swapRequestId);
        if (swap) {
          swap.status = 'accepted';
          // Update assignments
          if (!this.state.assignments[swap.fromDay]) this.state.assignments[swap.fromDay] = {};
          if (!this.state.assignments[swap.wantDay]) this.state.assignments[swap.wantDay] = {};

          const originalFromUserId = this.state.assignments[swap.fromDay][swap.fromSubject];
          const originalWantUserId = this.state.assignments[swap.wantDay][swap.wantSubject];

          this.state.assignments[swap.fromDay][swap.fromSubject] = originalWantUserId;
          this.state.assignments[swap.wantDay][swap.wantSubject] = originalFromUserId;
        }
        break;
      }
      case 'DECLINE_SWAP': {
        const { swapRequestId } = event.payload;
        const swap = this.state.swapRequests.find(s => s.id === swapRequestId);
        if (swap) swap.status = 'declined';
        break;
      }
      case 'VOTE_FINALIZE': {
        const { userId } = event.payload;
        if (!this.state.votes.finalize.includes(userId)) {
          this.state.votes.finalize.push(userId);
        }
        break;
      }
      case 'FINALIZE': {
        this.state.finalized = true;
        break;
      }
      case 'CHAT_MESSAGE': {
        this.state.chat.push(event.payload);
        break;
      }
      default:
        console.warn(`Unknown event type: ${event.type}`);
    }

    if (this.onStateChange) {
      this.onStateChange({ ...this.state });
    }
    
    return true; // Successfully applied new event
  }

  // Load a full state snapshot (e.g., from sync)
  loadSnapshot(snapshot) {
    this.state = snapshot.state;
    this.vectorClock = snapshot.vectorClock;
    this.processedEventIds = new Set(snapshot.processedEventIds);
    this.eventLog = snapshot.eventLog;

    if (this.onStateChange) {
      this.onStateChange({ ...this.state });
    }
  }

  // Get full state snapshot to send to another peer
  getSnapshot() {
    return {
      state: this.state,
      vectorClock: this.vectorClock,
      processedEventIds: Array.from(this.processedEventIds),
      eventLog: this.eventLog
    };
  }

  // Deterministic Auto-Assignment Algorithm
  async runAutoAssign() {
    if (this.state.finalized) return null;

    const days = Object.keys(this.state.timetable);
    const newAssignments = {};

    days.forEach(day => {
      const subjects = this.state.timetable[day] || [];
      if (subjects.length === 0) return;

      newAssignments[day] = {};

      // Get present members for this day
      const presentMembers = Object.keys(this.state.availability).filter(userId => 
        this.state.availability[userId].includes(day)
      );

      // Sort alphabetically (deterministic)
      presentMembers.sort((a, b) => a.localeCompare(b));

      if (presentMembers.length === 0) {
        subjects.forEach(subject => {
          newAssignments[day][subject] = "unassigned";
        });
      } else {
        subjects.forEach((subject, index) => {
          const assignedUser = presentMembers[index % presentMembers.length];
          newAssignments[day][subject] = assignedUser;
        });
      }
    });

    const event = await this.createEvent('AUTO_ASSIGN', { assignments: newAssignments });
    this.applyEvent(event, true);
    return event; // to be broadcast
  }
}
