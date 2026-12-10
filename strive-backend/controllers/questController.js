// questController.js

// Imports
const asyncHandler = require('express-async-handler')
const { genQuests, genReplacementQuest } = require('../utils/quests/generate')
const { QUEST_CONFIG, MAX_WEEKLY_RESPINS } = require('../utils/quests/config')
const { getISOWeekString, getStartOfWeek } = require('../utils/dateFormat')

// Model Imports
const Quest = require('../models/questModel')
const User = require('../models/userModel')

// Generating a set of quests is slow and costs an AI call. If a second request for the same
// user and duration arrives while one is running (e.g. two quick page loads), share the
// running one instead of creating duplicate quests. This is per server process.
const inFlightGenerations = new Map()

// Remember recent failures so a broken generation isn't retried on every page load
const FAILURE_COOLDOWN_MS = 5 * 60 * 1000
const recentFailures = new Map()

const generateOnce = (user, duration) => {
    const key = `${user._id}:${duration}`

    if (!inFlightGenerations.has(key)) {
        const generation = genQuests(user, duration)
            .finally(() => inFlightGenerations.delete(key))
        inFlightGenerations.set(key, generation)
    }

    return inFlightGenerations.get(key)
}

// ─── Respins ─────────────────────────────────────────────────────────────────
// The weekly counter stores the ISO week it belongs to, so a new calendar week
// (Mon-Sun) simply reads as zero used. No reset job is needed.
const getRespinInfo = (user) => {
    const stored = user.questRespins
    const used = stored?.week === getISOWeekString() ? stored.count : 0

    const resetsOn = getStartOfWeek(new Date())
    resetsOn.setDate(resetsOn.getDate() + 7)

    return {
        used,
        remaining: Math.max(MAX_WEEKLY_RESPINS - used, 0),
        limit: MAX_WEEKLY_RESPINS,
        resetsOn
    }
}

// Claims one respin atomically so two simultaneous requests can't both take the last one
const reserveRespin = async (userId) => {
    const week = getISOWeekString()

    // Same week and still under the limit
    const increment = () => User.findOneAndUpdate(
        { _id: userId, 'questRespins.week': week, 'questRespins.count': { $lt: MAX_WEEKLY_RESPINS } },
        { $inc: { 'questRespins.count': 1 } },
        { new: true }
    )

    const incremented = await increment()
    if (incremented) return incremented

    // First respin of a new week
    const started = await User.findOneAndUpdate(
        { _id: userId, 'questRespins.week': { $ne: week } },
        { $set: { questRespins: { week, count: 1 } } },
        { new: true }
    )
    if (started) return started

    // A simultaneous request may have just started the week, so try the increment once more
    return increment()
}

const refundRespin = (userId) => User.findOneAndUpdate(
    { _id: userId, 'questRespins.week': getISOWeekString(), 'questRespins.count': { $gt: 0 } },
    { $inc: { 'questRespins.count': -1 } }
)

// A quest can only be respun while it is active and untouched
const hasProgress = (quest) =>
    (quest.progressLog?.length ?? 0) > 0 ||
    (quest.completion?.currentCount ?? 0) > 0 ||
    (quest.completion?.currentVolume ?? 0) > 0

/**
 * @desc    Replace an active quest that has no progress with a newly generated one (3 per week)
 * @route   POST /api/quests/:id/respin
 * @access  Private
 */
const respinQuest = asyncHandler(async (req, res) => {
    const userId = req.user.id
    const user = await User.findById(userId)

    if (!user) {
        res.status(404)
        throw new Error('User not found')
    }

    const quest = await Quest.findOne({ _id: req.params.id, user: userId })

    if (!quest) {
        res.status(404)
        throw new Error('Quest not found')
    }

    if (quest.status !== 'active' || quest.expiry <= new Date()) {
        res.status(400)
        throw new Error('Only active quests can be respun')
    }

    if (hasProgress(quest)) {
        res.status(400)
        throw new Error('Quests with progress cannot be respun')
    }

    const reserved = await reserveRespin(userId)

    if (!reserved) {
        return res.status(403).json({
            message: `You have used all ${MAX_WEEKLY_RESPINS} respins this week`,
            respins: getRespinInfo(user)
        })
    }

    let replacement
    try {
        replacement = await genReplacementQuest(user, quest)
    } catch (error) {
        await refundRespin(userId)

        if (error.message === 'ANTHROPIC_CREDIT_EXHAUSTED') {
            return res.status(502).json({ message: 'Quest generation is currently unavailable' })
        }

        throw error
    }

    // Remove the old quest only if it is still untouched, in case a workout logged
    // progress against it while the new one was being generated
    const removed = await Quest.findOneAndDelete({
        _id: quest._id,
        user: userId,
        status: 'active',
        progressLog: { $size: 0 }
    })

    if (!removed) {
        await Quest.deleteOne({ _id: replacement._id })
        await refundRespin(userId)
        res.status(409)
        throw new Error('Quest changed while respinning, please try again')
    }

    res.status(200).json({ quest: replacement, respins: getRespinInfo(reserved) })
})

/**
 * @desc    Generate user's quests
 * @route   POST /api/quests/generate/:duration
 * @access  Private
 */
const generateQuests = asyncHandler(async (req, res) => {
    const { duration } = req.params
    const user = await User.findById(req.user.id)

    if (!user) {
        res.status(404)
        throw new Error('User not found')
    }

    if (!QUEST_CONFIG[duration]) {
        res.status(400)
        throw new Error(`Invalid quest duration: ${duration}`)
    }

    // Quests are rewarded with SP and cost an AI call each, so only allow a new
    // set once the current one for this duration has expired
    const existing = await Quest.countDocuments({
        user: user._id,
        duration,
        status: { $in: ['active', 'completed'] },
        expiry: { $gte: new Date() }
    })
    if (existing > 0) {
        res.status(409)
        throw new Error(`You already have ${duration} quests`)
    }

    try {
        const quests = await generateOnce(user, duration)
        res.status(200).json({ message: `${duration} quests generated!`, quests })
    } catch (error) {
        if (error.message === 'ANTHROPIC_CREDIT_EXHAUSTED') {
            return res.status(502).json({ message: 'Quest generation is currently unavailable' })
        }

        throw error
    }
})

/**
 * @desc    Retrieve all the user's quests (with auto-expiry and full refresh)
 * @route   GET /api/quests
 * @access  Private
 */
const getQuests = asyncHandler(async (req, res) => {
    const userId = req.user.id
    const user = await User.findById(userId)

    if (!user) {
        res.status(404)
        throw new Error('User not found')
    }

    const now = new Date()

    // Mark ALL expired quests (both active and completed) as expired
    await Quest.updateMany(
        { 
            user: userId, 
            status: { $in: ['active', 'completed'] },
            expiry: { $lt: now }
        },
        { status: 'expired' }
    )

    const findCurrentQuests = () => Quest.find({
        user: userId,
        status: { $in: ['active', 'completed'] },
        expiry: { $gte: now }
    }).sort({ expiry: 1 })

    let quests = await findCurrentQuests()

    // Generate a new set for any duration that has none that are not expired
    const missingDurations = Object.keys(QUEST_CONFIG).filter(duration =>
        !quests.some(q => q.duration === duration)
    )

    // Skip durations that failed recently so page loads don't re-trigger model calls
    const retryable = missingDurations.filter(duration => {
        const failedAt = recentFailures.get(`${userId}:${duration}`)
        return !failedAt || Date.now() - failedAt > FAILURE_COOLDOWN_MS
    })

    if (retryable.length > 0) {
        const results = await Promise.allSettled(retryable.map(duration => generateOnce(user, duration)))

        results.forEach((result, i) => {
            if (result.status === 'rejected') {
                recentFailures.set(`${userId}:${retryable[i]}`, Date.now())
                console.error(`Quest generation failed (${retryable[i]}):`, result.reason?.message)
            } else {
                recentFailures.delete(`${userId}:${retryable[i]}`)
            }
        })

        quests = await findCurrentQuests()
    }

    const groupedQuests = {
        daily: quests.filter(q => q.duration === 'daily'),
        weekly: quests.filter(q => q.duration === 'weekly'),
        monthly: quests.filter(q => q.duration === 'monthly')
    }

    res.status(200).json({ quests: groupedQuests, respins: getRespinInfo(user) })
})

module.exports = {
    getQuests,
    generateQuests,
    respinQuest
}