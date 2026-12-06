import React, { useState, useEffect, useRef } from 'react';
import { DateTime } from 'luxon';
import { v4 as uuidv4 } from 'uuid';
import { ClassworkNegotiationState } from '../utils/ClassworkNegotiationState.js';
import { joinMeetingTopic } from '../data_exchange/meetingConnection.js';
import { getWallClockTime } from '../wallClock.js';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export default function ClassworkNegotiationMeeting({ groupId, adminId, myUserId, groupMembers, onClose }) {
  const [meetingState, setMeetingState] = useState(null);
  const [manager, setManager] = useState(null);
  const [connection, setConnection] = useState(null);
  const [chatInput, setChatInput] = useState('');

  // 1. Initialize State Manager and Network Connection
  useEffect(() => {
    let conn;
    let isMounted = true;

    async function initMeeting() {
      // Generate week identifier
      const wallTime = await getWallClockTime(); // { hours, minutes, timezone }
      
      let now = DateTime.now();
      if (wallTime && wallTime.timezone) {
        now = now.setZone(wallTime.timezone);
      }
      const weekId = `${now.year}-W${now.weekNumber}`;

      if (!isMounted) return;

      // Callback to send sync requests
      const requestSync = (peerId) => {
        if (connectionRef.current) {
          connectionRef.current.send({
            type: 'SYNC_REQ',
            peerId: peerId
          });
        }
      };

      const stateManager = new ClassworkNegotiationState(weekId, myUserId, (newState) => {
        setMeetingState(newState);
      }, requestSync);

      setManager(stateManager);
      setMeetingState(stateManager.state);

      // Join P2P Topic
      conn = joinMeetingTopic(groupId, weekId, myUserId, (data, from) => {
        if (data.type === 'EVENT') {
          const isNew = stateManager.applyEvent(data.event, false);
          if (isNew && data.event.fromPeer !== myUserId) {
            // Rebroadcast to mesh (Gossip loop prevention: don't rebroadcast our own events or duplicates)
            conn.send(data);
          }
        } else if (data.type === 'SYNC_REQ' && data.peerId === myUserId) {
          conn.send({
            type: 'SYNC_RES',
            targetId: from,
            snapshot: stateManager.getSnapshot()
          });
        } else if (data.type === 'SYNC_RES' && data.targetId === myUserId) {
          stateManager.loadSnapshot(data.snapshot);
        }
      });

      setConnection(conn);
      connectionRef.current = conn;
    }

    initMeeting();

    return () => {
      isMounted = false;
      if (conn) conn.close();
    };
  }, [groupId, myUserId]);

  const connectionRef = useRef(null);

  // Helper to dispatch event
  const dispatchEvent = async (type, payload) => {
    if (!manager || !connection) return;
    const event = await manager.createEvent(type, payload);
    manager.applyEvent(event, true);
    connection.send({ type: 'EVENT', event });
  };

  if (!meetingState) return <div>Loading Meeting...</div>;

  const { timetable, availability, assignments, swapRequests, chat, eventLog, votes, finalized } = meetingState;

  const handleTimetableChange = (day, subjectsStr) => {
    const subjects = subjectsStr.split(',').map(s => s.trim()).filter(s => s);
    dispatchEvent('EDIT_TIMETABLE', { day, subjects });
  };

  const handleAvailabilityToggle = (day) => {
    const myAvail = availability[myUserId] || [];
    const newAvail = myAvail.includes(day)
      ? myAvail.filter(d => d !== day)
      : [...myAvail, day];
    dispatchEvent('UPDATE_AVAILABILITY', { userId: myUserId, days: newAvail });
  };

  const runAutoAssign = async () => {
    const event = await manager.runAutoAssign();
    if (event) {
      connection.send({ type: 'EVENT', event });
    }
  };

  const proposeSwap = (fromSubject, fromDay, wantSubject, wantDay) => {
    dispatchEvent('PROPOSE_SWAP', {
      id: uuidv4(),
      from: myUserId,
      fromSubject,
      fromDay,
      wantSubject,
      wantDay,
      status: 'pending'
    });
  };

  const acceptSwap = (swapId) => {
    dispatchEvent('SWAP_CONFIRMED', { swapRequestId: swapId });
  };

  const sendChat = async (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const wallTime = await getWallClockTime();
    let localTimeStr = '';
    if (wallTime) {
      localTimeStr = `${String(wallTime.hours).padStart(2, '0')}:${String(wallTime.minutes).padStart(2, '0')} ${wallTime.timezone || ''}`;
    } else {
      localTimeStr = DateTime.now().toFormat('HH:mm');
    }
    
    dispatchEvent('CHAT_MESSAGE', {
      id: uuidv4(),
      from: myUserId,
      text: chatInput,
      localTime: localTimeStr
    });
    setChatInput('');
  };

  const proposeFinalize = () => {
    dispatchEvent('VOTE_FINALIZE', { userId: myUserId });
  };

  const finalizeMeeting = async () => {
    dispatchEvent('FINALIZE', {});
    
    // Save to networkingDb
    if (window.electron && window.electron.saveClassworkResponsibilities) {
        for (const day of Object.keys(assignments)) {
            for (const [subject, userId] of Object.entries(assignments[day])) {
                await window.electron.saveClassworkResponsibilities(
                    groupId,
                    meetingState.weekId,
                    day,
                    subject,
                    userId,
                    DateTime.now().toISO()
                );
            }
        }
        
        // Sync to Turso (could trigger an IPC event to sync)
        await window.electron.syncGroupActivities(groupId, {
            [Date.now()]: {
                code: 'CLASSWORK_FINALIZED',
                user_id: myUserId,
                meta: assignments,
                human_readable: 'Classwork responsibilities finalized'
            }
        });
    }
  };

  const nonAdminCount = (groupMembers || []).filter(m => m !== adminId).length;
  const voteCount = votes.finalize.filter(id => id !== adminId).length;
  const canFinalize = myUserId === adminId && (nonAdminCount === 0 || (voteCount / nonAdminCount) >= 0.4);

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col p-4 overflow-hidden">
      <div className="flex justify-between items-center border-b border-gray-700 pb-2 mb-4">
        <h2 className="text-2xl font-bold">Classwork Negotiation: {meetingState.weekId}</h2>
        <button onClick={onClose} className="px-4 py-2 bg-red-600 rounded">Close</button>
      </div>

      <div className="flex-1 grid grid-cols-3 gap-4 overflow-y-auto">
        {/* Left Col: Timetable & Availability */}
        <div className="space-y-4">
          <div className="bg-gray-800 p-4 rounded">
            <h3 className="font-bold mb-2">Timetable</h3>
            {DAYS.map(day => (
              <div key={day} className="flex justify-between items-center mb-2">
                <span className="capitalize w-24">{day}</span>
                <input
                  type="text"
                  className="bg-gray-700 p-1 flex-1 rounded text-white"
                  placeholder="Math, Physics..."
                  value={(timetable[day] || []).join(', ')}
                  onChange={(e) => handleTimetableChange(day, e.target.value)}
                  disabled={finalized}
                />
              </div>
            ))}
          </div>

          <div className="bg-gray-800 p-4 rounded">
            <h3 className="font-bold mb-2">My Availability</h3>
            <div className="grid grid-cols-2 gap-2">
              {DAYS.map(day => (
                <label key={day} className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    checked={(availability[myUserId] || []).includes(day)}
                    onChange={() => handleAvailabilityToggle(day)}
                    disabled={finalized}
                  />
                  <span className="capitalize">{day}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Middle Col: Assignments & Swaps */}
        <div className="space-y-4">
          <div className="bg-gray-800 p-4 rounded">
            <div className="flex justify-between items-center mb-2">
              <h3 className="font-bold">Assignment Board</h3>
              {!finalized && (
                <button onClick={runAutoAssign} className="bg-blue-600 px-3 py-1 rounded text-sm">
                  Run Auto-Assign
                </button>
              )}
            </div>
            <div className="space-y-2">
              {Object.keys(assignments).length === 0 && <div className="text-gray-400 text-sm">No assignments yet.</div>}
              {Object.keys(assignments).map(day => (
                <div key={day} className="border border-gray-600 p-2 rounded">
                  <strong className="capitalize block border-b border-gray-600 mb-1">{day}</strong>
                  {Object.entries(assignments[day]).map(([subject, user]) => (
                    <div key={subject} className="flex justify-between text-sm">
                      <span>{subject}</span>
                      <span className={user === 'unassigned' ? 'text-red-400' : 'text-green-400'}>
                        {user === myUserId ? 'Me' : user}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-gray-800 p-4 rounded">
            <h3 className="font-bold mb-2">Swap Requests</h3>
            <div className="space-y-2">
               {swapRequests.map(swap => (
                 <div key={swap.id} className="text-sm border border-gray-600 p-2 rounded">
                   <div>From: {swap.from} ({swap.fromSubject} on {swap.fromDay})</div>
                   <div>Wants: {swap.wantSubject} on {swap.wantDay}</div>
                   <div className="mt-1 flex justify-between items-center">
                     <span className="text-xs uppercase text-yellow-500">{swap.status}</span>
                     {!finalized && swap.status === 'pending' && swap.from !== myUserId && (
                       <button onClick={() => acceptSwap(swap.id)} className="bg-green-600 px-2 py-1 rounded text-xs">Accept</button>
                     )}
                   </div>
                 </div>
               ))}
            </div>
          </div>
        </div>

        {/* Right Col: Chat & Event Log */}
        <div className="flex flex-col space-y-4">
          <div className="bg-gray-800 p-4 rounded flex-1 flex flex-col">
            <h3 className="font-bold mb-2">Live Chat</h3>
            <div className="flex-1 overflow-y-auto mb-2 space-y-1">
              {chat.map(msg => (
                <div key={msg.id} className="text-sm">
                  <span className="text-gray-400 text-xs mr-2">[{msg.localTime}]</span>
                  <strong className={msg.from === myUserId ? 'text-blue-400' : 'text-gray-300'}>{msg.from}: </strong>
                  <span>{msg.text}</span>
                </div>
              ))}
            </div>
            <form onSubmit={sendChat} className="flex">
              <input
                type="text"
                className="flex-1 bg-gray-700 rounded-l p-2 text-sm"
                placeholder="Message..."
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
              />
              <button type="submit" className="bg-blue-600 px-3 rounded-r text-sm">Send</button>
            </form>
          </div>

          <div className="bg-gray-800 p-4 rounded h-48 overflow-y-auto">
            <h3 className="font-bold mb-2">Event Log</h3>
            <div className="space-y-1">
              {eventLog.map(evt => (
                <div key={evt.id} className="text-xs text-gray-400">
                  [{DateTime.fromISO(evt.time).toFormat('HH:mm:ss')}] {evt.from.slice(0,6)}: {evt.type}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Finalize Bar */}
      <div className="mt-4 p-4 bg-gray-800 rounded flex justify-between items-center">
        <div>
          <span className="font-bold mr-4">Finalize Votes:</span>
          <span>{votes.finalize.length} / {nonAdminCount > 0 ? nonAdminCount : 'N/A'} (Needs 40% of non-admins)</span>
        </div>
        <div className="space-x-4">
          {!finalized && !votes.finalize.includes(myUserId) && (
            <button onClick={proposeFinalize} className="bg-yellow-600 px-4 py-2 rounded font-bold">Propose Finalize</button>
          )}
          {!finalized && myUserId === adminId && (
            <button
              onClick={finalizeMeeting}
              disabled={!canFinalize}
              className={`px-4 py-2 rounded font-bold ${canFinalize ? 'bg-red-600' : 'bg-gray-600 text-gray-400 cursor-not-allowed'}`}
            >
              Finalize
            </button>
          )}
          {finalized && <span className="text-green-500 font-bold uppercase tracking-widest">Meeting Finalized</span>}
        </div>
      </div>
    </div>
  );
}
