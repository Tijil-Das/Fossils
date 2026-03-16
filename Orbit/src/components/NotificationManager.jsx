import { useEffect, useRef } from 'react';
import { getPlannerTasks, updatePlannerTask, addPlannerTask } from '../utils/store';

const REMINDER_HOUR = 9;  // 9 AM for due-date reminders
const CHECK_INTERVAL = 30000; // 30 seconds

const NotificationManager = () => {
    const intervalRef = useRef(null);
    const lastDueDateCheckRef = useRef(null); // Track last due-date check date

    useEffect(() => {
        const sendNotification = (title, body) => {
            if (window.electron && window.electron.showNotification) {
                window.electron.showNotification(title, body);
            }
        };

        const checkNotifications = () => {
            const tasks = getPlannerTasks();
            const now = new Date();
            const todayStr = now.toISOString().split('T')[0];
            const currentHour = now.getHours();
            const currentMinutes = currentHour * 60 + now.getMinutes();

            tasks.forEach(task => {
                if (task.status === 'completed') return;

                // 1. SCHEDULED TIME NOTIFICATIONS (existing behavior — exact-time match)
                if (task.scheduledTime?.start && task.scheduledDate) {
                    const scheduledDateStr = new Date(task.scheduledDate).toISOString().split('T')[0];
                    if (scheduledDateStr === todayStr) {
                        const [h, m] = task.scheduledTime.start.split(':').map(Number);
                        const taskMinutes = h * 60 + m;
                        if (Math.abs(currentMinutes - taskMinutes) < 1 && !task.notified) {
                            sendNotification(
                                '🔔 Scheduled Task',
                                `It's time for: ${task.title}`
                            );
                            updatePlannerTask(task.id, { notified: true });
                        }
                    }
                }

                // 2. DUE-DATE MORNING REMINDER (new — fires at ~9 AM)
                if (task.dueDate && !task.notifiedDue && lastDueDateCheckRef.current !== todayStr) {
                    const dueDateStr = new Date(task.dueDate).toISOString().split('T')[0];

                    if (currentHour >= REMINDER_HOUR) {
                        if (dueDateStr === todayStr) {
                            // Due today
                            sendNotification(
                                '📅 Due Today',
                                `"${task.title}" is due today`
                            );
                            updatePlannerTask(task.id, { notifiedDue: true });
                        } else if (dueDateStr < todayStr) {
                            // Overdue
                            sendNotification(
                                '⚠️ Overdue Task',
                                `"${task.title}" was due and is still incomplete`
                            );
                            updatePlannerTask(task.id, { notifiedDue: true });
                        }
                    }
                }
            });

            // Mark that we've done the due-date check for today
            if (currentHour >= REMINDER_HOUR && lastDueDateCheckRef.current !== todayStr) {
                lastDueDateCheckRef.current = todayStr;
            }

            // 3. RECURRING TASK DAILY RESET
            // At midnight (or first check after midnight for a new day), reset daily recurring tasks
            handleRecurringTasks(tasks, todayStr);
        };

        const handleRecurringTasks = (tasks, todayStr) => {
            tasks.forEach(task => {
                if (!task.recurring || task.recurring.frequency !== 'daily') return;
                if (task.status !== 'completed') return;

                // If completed and recurring daily, check if it was completed on a previous day
                const completedDate = task.completedAt
                    ? new Date(task.completedAt).toISOString().split('T')[0]
                    : null;

                if (completedDate && completedDate < todayStr && !task.recurringReset) {
                    // Clone the task for today
                    const newTask = {
                        title: task.title,
                        description: task.description || '',
                        type: task.type,
                        priority: task.priority,
                        subject: task.subject || null,
                        dueDate: new Date(todayStr).toISOString(),
                        scheduledDate: task.scheduledDate ? new Date(todayStr).toISOString() : null,
                        scheduledTime: task.scheduledTime || null,
                        estimatedMinutes: task.estimatedMinutes || 60,
                        recurring: { ...task.recurring },
                        subtasks: (task.subtasks || []).map(st => ({
                            ...st,
                            completed: false
                        })),
                        notified: false,
                        notifiedDue: false
                    };

                    addPlannerTask(newTask);
                    // Mark source as already reset to prevent duplicate creation
                    updatePlannerTask(task.id, { recurringReset: true });
                }
            });
        };

        // Initial check
        checkNotifications();

        // Set interval
        intervalRef.current = setInterval(checkNotifications, CHECK_INTERVAL);

        return () => {
            if (intervalRef.current) {
                clearInterval(intervalRef.current);
            }
        };
    }, []);

    return null; // Headless component
};

export default NotificationManager;
