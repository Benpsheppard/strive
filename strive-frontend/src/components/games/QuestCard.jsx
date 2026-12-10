// QuestCard.jsx

import { useState, useRef, useEffect } from 'react'
import { useSelector, useDispatch } from 'react-redux'
import { FaCheckCircle, FaSyncAlt } from 'react-icons/fa'
import { toast } from 'react-toastify'

import { respinQuest } from '../../features/quests/questSlice'
import { getErrorMessage } from '../../utils/getErrorMessage.js'
import Button from '../ui/Button.jsx'
import { formatWeight, formatDistance, formatSeconds, formatNumber, kgToLbs, getWeightUnit } from '../../utils/formatValues'
import Card from '../ui/Card.jsx'
import ProgressBar from './ProgressBar'
import { cx } from '../../utils/cx.js'

const PROGRESSIVE_LABELS = {
    max_weight: 'Best weight',
    max_reps: 'Best reps',
    session_volume: 'Best session volume',
    total_distance: 'Best distance',
    total_duration: 'Best duration'
}

// Format a progressive quest value according to its metric
const formatProgressiveValue = (metric, value, useImperial) => {
    switch (metric) {
        case 'max_reps':
            return `${formatNumber(value)} reps`
        case 'total_distance':
            return formatDistance(value, useImperial)
        case 'total_duration':
            return formatSeconds(value)
        default:
            return formatWeight(value, useImperial)
    }
}

// Only quests that are active and untouched can be swapped for a new one
const canRespin = (quest) =>
    quest.status === 'active' &&
    !(quest.progressLog?.length > 0) &&
    !(quest.completion?.currentCount > 0) &&
    !(quest.completion?.currentVolume > 0)

const QuestCard = ({ quest }) => {
    const dispatch = useDispatch()
    const { user } = useSelector((state) => state.auth)
    const { respins, respinningId, lastRespunId } = useSelector((state) => state.quest)
    const [confirming, setConfirming] = useState(false)
    const keepRef = useRef(null)

    const respinsLeft = respins?.remaining ?? 0
    const respinning = respinningId === quest._id
    const showRespin = respins && canRespin(quest)

    // Move focus into the confirmation so keyboard users land on it (and Escape backs out)
    useEffect(() => {
        if (confirming) keepRef.current?.focus()
    }, [confirming])

    const handleRespin = async () => {
        setConfirming(false)

        try {
            await dispatch(respinQuest(quest._id)).unwrap()
        } catch (error) {
            toast.error(getErrorMessage(error))
        }
    }

    const { completion = {} } = quest
    const done = quest.status === 'completed'
    const exerciseName = [completion.exercise, completion.selectedEquipment && `(${completion.selectedEquipment})`].filter(Boolean).join(' ')

    return (
        <Card
            raised
            as="article"
            onKeyDown={(event) => event.key === 'Escape' && confirming && setConfirming(false)}
            className={cx(
                'flex h-full flex-col gap-3',
                done && 'opacity-75',
                lastRespunId === quest._id && 'quest-swapped'
            )}
        >
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h3 className="flex items-center gap-2 font-display text-xl font-bold text-fg">
                        {done && <FaCheckCircle aria-label="Completed" className="text-success" />}
                        {quest.title}
                    </h3>
                    <p className="text-sm text-muted">{quest.description}</p>
                </div>

                {showRespin && (
                    <button
                        type="button"
                        onClick={() => setConfirming(true)}
                        disabled={respinsLeft === 0 || respinning || confirming}
                        aria-label={respinsLeft === 0 ? 'No respins left this week' : `Respin ${quest.title}`}
                        title={respinsLeft === 0 ? 'No respins left this week' : `Respin quest (${respinsLeft} left)`}
                        className="-mr-1 -mt-1 grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-fg disabled:opacity-40"
                    >
                        <FaSyncAlt aria-hidden="true" className={cx('size-5', respinning && 'animate-spin')} />
                    </button>
                )}
            </div>

            <div className="mt-auto space-y-3">
                {quest.questType === 'strength' && (
                    <p className="text-sm">
                        <span className="font-semibold text-fg">{exerciseName}</span>
                        <span className="block text-muted">{formatWeight(completion.weight, user.useImperial)} × {completion.reps} reps</span>
                    </p>
                )}

                {quest.questType === 'progressive' && (
                    <p className="text-sm">
                        <span className="font-semibold text-fg">{exerciseName}</span>
                        <span className="block text-muted">
                            {PROGRESSIVE_LABELS[completion.metric] || 'Current best'} to beat: {formatProgressiveValue(completion.metric, completion.baseline, user.useImperial)}
                        </span>
                    </p>
                )}

                {quest.questType === 'consistency' && (
                    <ProgressBar numerator={completion.currentCount} denominator={completion.targetCount} label={quest.title} />
                )}

                {quest.questType === 'volume' && (
                    <ProgressBar
                        numerator={Math.round(user.useImperial ? kgToLbs(completion.currentVolume) : completion.currentVolume)}
                        denominator={Math.round(user.useImperial ? kgToLbs(completion.targetVolume) : completion.targetVolume)}
                        unit={getWeightUnit(user.useImperial)}
                        label={quest.title}
                    />
                )}

                {confirming ? (
                    <div role="group" aria-label="Confirm respin" className="space-y-3 border-t border-line pt-3">
                        <p className="text-sm text-fg">
                            Swap this for a new quest? It uses 1 of your {respinsLeft} respins left.
                        </p>
                        <div className="flex gap-2">
                            <Button ref={keepRef} variant="secondary" size="sm" onClick={() => setConfirming(false)}>
                                Keep quest
                            </Button>
                            <Button size="sm" onClick={handleRespin}>
                                Respin
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="flex items-center justify-between border-t border-line pt-3 text-sm">
                        <span className="font-semibold text-accent-fg">+{quest.reward} SP</span>
                        <span className="text-muted">
                            {done ? 'Completed' : `Expires ${new Date(quest.expiry).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`}
                        </span>
                    </div>
                )}
            </div>
        </Card>
    )
}

export default QuestCard
