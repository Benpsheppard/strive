// Covers respinQuest; quest generation and the models are mocked

jest.mock('../models/questModel')
jest.mock('../models/userModel')
jest.mock('../utils/quests/generate', () => ({
    genQuests: jest.fn(),
    genReplacementQuest: jest.fn()
}))

const Quest = require('../models/questModel')
const User = require('../models/userModel')
const { genReplacementQuest } = require('../utils/quests/generate')
const { respinQuest } = require('../controllers/questController')
const { getISOWeekString } = require('../utils/dateFormat')

const createRes = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
})

const req = { user: { id: 'user123' }, params: { id: 'quest1' } }
const future = () => new Date(Date.now() + 60 * 60 * 1000)

const activeQuest = (overrides = {}) => ({
    _id: 'quest1',
    status: 'active',
    expiry: future(),
    progressLog: [],
    completion: {},
    ...overrides
})

describe('respinQuest', () => {
    beforeEach(() => {
        jest.resetAllMocks()
        User.findById.mockResolvedValue({ _id: 'user123' })
        Quest.findOne.mockResolvedValue(activeQuest())
    })

    test('replaces the quest, deletes the old one and returns the respin count', async () => {
        const replacement = { _id: 'quest2' }
        User.findOneAndUpdate.mockResolvedValueOnce({
            questRespins: { week: getISOWeekString(), count: 1 }
        })
        genReplacementQuest.mockResolvedValue(replacement)
        Quest.findOneAndDelete.mockResolvedValue({ _id: 'quest1' })

        const res = createRes()
        await respinQuest(req, res)

        expect(res.status).toHaveBeenCalledWith(200)
        const body = res.json.mock.calls[0][0]
        expect(body.quest).toBe(replacement)
        expect(body.respins).toMatchObject({ used: 1, remaining: 2, limit: 3 })
        expect(Quest.findOneAndDelete).toHaveBeenCalledWith(expect.objectContaining({ _id: 'quest1' }))
    })

    test('starts a fresh count when the stored week is out of date', async () => {
        User.findOneAndUpdate
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ questRespins: { week: getISOWeekString(), count: 1 } })
        genReplacementQuest.mockResolvedValue({ _id: 'quest2' })
        Quest.findOneAndDelete.mockResolvedValue({ _id: 'quest1' })

        const res = createRes()
        await respinQuest(req, res)

        expect(User.findOneAndUpdate.mock.calls[1][1]).toEqual({
            $set: { questRespins: { week: getISOWeekString(), count: 1 } }
        })
        expect(res.status).toHaveBeenCalledWith(200)
    })

    test('returns 403 and does not generate once the limit is used', async () => {
        User.findOneAndUpdate.mockResolvedValue(null)
        User.findById.mockResolvedValue({
            _id: 'user123',
            questRespins: { week: getISOWeekString(), count: 3 }
        })

        const res = createRes()
        await respinQuest(req, res)

        expect(res.status).toHaveBeenCalledWith(403)
        expect(res.json.mock.calls[0][0].respins.remaining).toBe(0)
        expect(genReplacementQuest).not.toHaveBeenCalled()
    })

    test('404 when the quest is not found for this user', async () => {
        Quest.findOne.mockResolvedValue(null)

        await expect(respinQuest(req, createRes())).rejects.toThrow('Quest not found')
        expect(Quest.findOne).toHaveBeenCalledWith({ _id: 'quest1', user: 'user123' })
    })

    test.each([
        ['completed', { status: 'completed' }],
        ['expired by date', { expiry: new Date(Date.now() - 1000) }],
        ['logged progress', { progressLog: [{ value: 1 }] }],
        ['a consistency count', { completion: { currentCount: 1 } }],
        ['a volume total', { completion: { currentVolume: 100 } }]
    ])('400 for a quest that is %s', async (_label, overrides) => {
        Quest.findOne.mockResolvedValue(activeQuest(overrides))

        const res = createRes()
        await expect(respinQuest(req, res)).rejects.toThrow()

        expect(res.status).toHaveBeenCalledWith(400)
        expect(User.findOneAndUpdate).not.toHaveBeenCalled()
    })

    test('refunds the respin when generation fails', async () => {
        User.findOneAndUpdate.mockResolvedValue({ questRespins: { week: getISOWeekString(), count: 1 } })
        genReplacementQuest.mockRejectedValue(new Error('boom'))

        await expect(respinQuest(req, createRes())).rejects.toThrow('boom')

        const refund = User.findOneAndUpdate.mock.calls.at(-1)
        expect(refund[1]).toEqual({ $inc: { 'questRespins.count': -1 } })
        expect(Quest.findOneAndDelete).not.toHaveBeenCalled()
    })

    test('502 and a refund when AI credit is exhausted', async () => {
        User.findOneAndUpdate.mockResolvedValue({ questRespins: { week: getISOWeekString(), count: 1 } })
        genReplacementQuest.mockRejectedValue(new Error('ANTHROPIC_CREDIT_EXHAUSTED'))

        const res = createRes()
        await respinQuest(req, res)

        expect(res.status).toHaveBeenCalledWith(502)
        expect(User.findOneAndUpdate.mock.calls.at(-1)[1]).toEqual({ $inc: { 'questRespins.count': -1 } })
    })

    test('discards the replacement and refunds if the old quest changed meanwhile', async () => {
        User.findOneAndUpdate.mockResolvedValue({ questRespins: { week: getISOWeekString(), count: 1 } })
        genReplacementQuest.mockResolvedValue({ _id: 'quest2' })
        Quest.findOneAndDelete.mockResolvedValue(null)

        const res = createRes()
        await expect(respinQuest(req, res)).rejects.toThrow('changed')

        expect(res.status).toHaveBeenCalledWith(409)
        expect(Quest.deleteOne).toHaveBeenCalledWith({ _id: 'quest2' })
        expect(User.findOneAndUpdate.mock.calls.at(-1)[1]).toEqual({ $inc: { 'questRespins.count': -1 } })
    })
})
