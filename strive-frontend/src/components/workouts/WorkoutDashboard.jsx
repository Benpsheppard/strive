// WorkoutDashboard.jsx
// Home screen between workouts: start training, see your level, this week and recent history

import { Link } from 'react-router-dom'
import Card from '../ui/Card.jsx'
import Button from '../ui/Button.jsx'
import PageTitle from '../ui/PageTitle.jsx'
import GuestCard from '../guest/GuestCard.jsx'
import GamesSummary from '../games/GamesSummary.jsx'
import BonusCard from '../games/BonusCard.jsx'
import Calendar from '../progress/Calendar.jsx'
import MonthCalendar from '../progress/MonthCalendar.jsx'
import MuscleGroupHeatmap from '../progress/MuscleGroupHeatmap.jsx'
import WorkoutItem from './WorkoutItem.jsx'
import RoutineChips from '../routines/RoutineChips.jsx'
import { queueFromRoutine, queueFromWorkout } from '../../utils/routineQueue.js'

const WorkoutDashBoard = ({ user, workouts, routines = [], routinesOffline = false, startWorkout }) => {
    const recent = [...workouts]
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .slice(0, 4)

    const isFirstWorkout = workouts.length === 0

    // The most recent workout that still has exercises that can be started again
    const lastWorkoutQueue = recent.length > 0 ? queueFromWorkout(recent[0]) : []

    return (
        <div className="space-y-4">
            <PageTitle accent={user.isGuest ? 'Guest' : user.username}>Welcome back,</PageTitle>

            {user.isGuest && <GuestCard workouts={workouts} />}

            <Card as="section" aria-label="Start a workout" className="space-y-3 text-center" raised>
                <h2 className="font-display text-3xl font-bold">
                    {isFirstWorkout ? 'Log your first ' : 'Ready to '}
                    <span className="text-accent-fg">{isFirstWorkout ? 'workout' : 'train?'}</span>
                </h2>
                {isFirstWorkout && (
                    <p className="text-muted">Pick an exercise, add your sets and finish to earn your first Strive Points.</p>
                )}
                <Button size="lg" fullWidth onClick={() => startWorkout()}>Start workout</Button>
                {lastWorkoutQueue.length > 0 && (
                    <Button variant="secondary" fullWidth onClick={() => startWorkout({ queue: lastWorkoutQueue, title: recent[0].title })}>
                        Repeat last workout ({recent[0].title})
                    </Button>
                )}

                {/* A brand-new user gets the simple version first; routines appear once there is something to repeat */}
                {(!isFirstWorkout || routines.length > 0) && (
                    <RoutineChips
                        routines={routines}
                        isOffline={routinesOffline}
                        onStart={(routine) => startWorkout({ queue: queueFromRoutine(routine), title: routine.name })}
                    />
                )}
            </Card>

            {/* Mobile: level, then the weekly calendar with its target bar. Desktop: level and weekly target on the left, month calendar on the right */}
            <div className="grid gap-4 md:grid-cols-2 md:items-start">
                <div className="space-y-4">
                    <GamesSummary user={user} />

                    <div className="md:hidden">
                        <Calendar workouts={workouts} target={user.target} showBonus={!user.isGuest} />
                    </div>

                    {!user.isGuest && (
                        <div className="hidden md:block">
                            <BonusCard user={user} workouts={workouts} />
                        </div>
                    )}
                </div>

                <div className="hidden md:block md:self-stretch">
                    <MonthCalendar workouts={workouts} />
                </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                <section aria-labelledby="recent-heading" className="space-y-3">
                    <div className="flex items-baseline justify-between">
                        <h2 id="recent-heading" className="font-display text-2xl font-bold">
                            Recent <span className="text-accent-fg">workouts</span>
                        </h2>
                        {workouts.length > 0 && (
                            <Link to="/prev-workouts" className="text-sm font-semibold text-accent-fg hover:underline">See all</Link>
                        )}
                    </div>

                    {recent.length === 0 ? (
                        <Card className="text-center text-muted">Your workouts will show up here.</Card>
                    ) : (
                        recent.map(workout => <WorkoutItem key={workout._id} workout={workout} />)
                    )}
                </section>

                <MuscleGroupHeatmap workouts={workouts} />
            </div>
        </div>
    )
}

export default WorkoutDashBoard
