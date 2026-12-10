const { startDatabase, stopDatabase, clearDatabase, buildApp, registerUser, auth, request } = require('../../test-support/integration')
const Quest = require('../../models/questModel')
const User = require('../../models/userModel')
const { getISOWeekString } = require('../../utils/dateFormat')

// Only the AI call is replaced; everything else runs against the in-memory database
jest.mock('../../utils/quests/generate', () => ({
    genQuests: jest.fn().mockResolvedValue([]),
    genReplacementQuest: jest.fn()
}))
const { genReplacementQuest } = require('../../utils/quests/generate')

jest.setTimeout(120000)

let app

beforeAll(async () => {
    await startDatabase()
    app = buildApp()
})

afterAll(stopDatabase)

beforeEach(async () => {
    await clearDatabase()
    genReplacementQuest.mockReset()
})

const makeQuest = (userId, overrides = {}) => Quest.create({
    user: userId,
    title: 'Lift',
    duration: 'daily',
    description: 'Do it',
    expiry: new Date(Date.now() + 24 * 60 * 60 * 1000),
    questType: 'strength',
    completion: { exercise: 'Bench Press', selectedEquipment: 'Barbell', weight: 60, reps: 8 },
    ...overrides
})

const respin = (token, id) => request(app).post(`/api/quests/${id}/respin`).set(auth(token))

describe('respinning quests', () => {
    beforeEach(() => {
        genReplacementQuest.mockImplementation(async (user, old) => makeQuest(user._id, { title: 'New', expiry: old.expiry }))
    })

    test('allows 3 respins a week and blocks the 4th', async () => {
        const { token, user } = await registerUser(app)
        const quests = await Promise.all([1, 2, 3, 4].map(() => makeQuest(user._id)))

        for (let i = 0; i < 3; i++) {
            const res = await respin(token, quests[i]._id)
            expect(res.status).toBe(200)
            expect(res.body.respins.used).toBe(i + 1)
        }

        const blocked = await respin(token, quests[3]._id)
        expect(blocked.status).toBe(403)
        expect(blocked.body.respins.remaining).toBe(0)
        expect(await Quest.exists({ _id: quests[3]._id })).toBeTruthy()
        expect(await Quest.exists({ _id: quests[0]._id })).toBeFalsy()
    })

    test('simultaneous respins cannot exceed the limit', async () => {
        const { token, user } = await registerUser(app)
        const quests = await Promise.all([1, 2, 3, 4, 5].map(() => makeQuest(user._id)))

        const results = await Promise.all(quests.map(q => respin(token, q._id)))

        expect(results.filter(r => r.status === 200)).toHaveLength(3)
        expect((await User.findById(user._id)).questRespins.count).toBe(3)
    })

    test('a new week starts the count again', async () => {
        const { token, user } = await registerUser(app)
        await User.updateOne({ _id: user._id }, { questRespins: { week: '2000-W01', count: 3 } })
        const quest = await makeQuest(user._id)

        const res = await respin(token, quest._id)

        expect(res.status).toBe(200)
        expect((await User.findById(user._id)).questRespins).toMatchObject({ week: getISOWeekString(), count: 1 })
    })

    test('does not use up a respin when generation fails', async () => {
        const { token, user } = await registerUser(app)
        const quest = await makeQuest(user._id)
        genReplacementQuest.mockRejectedValue(new Error('boom'))

        const res = await respin(token, quest._id)

        expect(res.status).toBeGreaterThanOrEqual(500)
        expect((await User.findById(user._id)).questRespins.count).toBe(0)
        expect(await Quest.exists({ _id: quest._id })).toBeTruthy()
    })

    test("cannot respin another user's quest or one with progress", async () => {
        const { token, user } = await registerUser(app)
        const other = await registerUser(app)
        const theirs = await makeQuest(other.user._id)
        const touched = await makeQuest(user._id, { progressLog: [{ value: 1 }] })

        expect((await respin(token, theirs._id)).status).toBe(404)
        expect((await respin(token, touched._id)).status).toBe(400)
        expect((await respin(token, 'not-an-id')).status).toBe(400)
    })
})
