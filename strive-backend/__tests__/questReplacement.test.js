// Covers genReplacementQuest; the AI call and models are mocked

const mockCreate = jest.fn()

jest.mock('@anthropic-ai/sdk', () => jest.fn().mockImplementation(() => ({
    messages: { create: mockCreate }
})))

jest.mock('../models/questModel')
jest.mock('../models/workoutModel')

const Quest = require('../models/questModel')
const Workout = require('../models/workoutModel')
const { genReplacementQuest } = require('../utils/quests/generate')

const bench = { name: 'Bench Press', muscleGroup: 'Chest', subMuscleGroup: 'Upper Chest', trackingMode: 'weight_reps' }
const squat = { name: 'Squat', muscleGroup: 'Legs', subMuscleGroup: 'Quads', trackingMode: 'weight_reps' }

const workouts = [{
    date: new Date('2026-09-09'),
    exercises: [
        { exercise: bench, selectedEquipment: 'Barbell', sets: [{ weight: 60, reps: 10 }] },
        { exercise: squat, selectedEquipment: 'Barbell', sets: [{ weight: 80, reps: 8 }] }
    ]
}]

const oldQuest = {
    _id: 'old1',
    duration: 'daily',
    questType: 'strength',
    expiry: new Date('2026-12-11T00:00:00Z'),
    reward: 100,
    completion: { exercise: 'Bench Press', selectedEquipment: 'Barbell', weight: 60, reps: 8 }
}

const user = { _id: 'user123', useImperial: false }

const aiQuest = (overrides = {}) => ({
    title: 'Squat Strength',
    questType: 'strength',
    duration: 'daily',
    description: 'Hit a heavier squat.',
    completion: { exercise: 'Squat', selectedEquipment: 'Barbell', weight: 85, reps: 5 },
    ...overrides
})

beforeEach(() => {
    jest.resetAllMocks()
    Workout.find.mockReturnValue({
        sort: () => ({ limit: () => ({ populate: () => Promise.resolve(workouts) }) })
    })
    // The old quest is still active, so it comes back from the "existing quests" lookup
    Quest.find.mockResolvedValue([oldQuest])
    Quest.create.mockImplementation(async (data) => data)
})

describe('genReplacementQuest', () => {
    test('creates one quest of the same type that keeps the old expiry, duration and reward', async () => {
        mockCreate.mockResolvedValue({
            content: [{ type: 'tool_use', name: 'submit_quests', input: { quests: [aiQuest()] } }]
        })

        const result = await genReplacementQuest(user, oldQuest)

        expect(result).toMatchObject({
            user: 'user123',
            questType: 'strength',
            duration: 'daily',
            expiry: oldQuest.expiry,
            reward: 100,
            progressLog: []
        })
        expect(result.completion.exercise).toBe('Squat')
        expect(Quest.create).toHaveBeenCalledTimes(1)
    })

    test('asks the AI for exactly one quest and tells it to avoid the quest being replaced', async () => {
        mockCreate.mockResolvedValue({
            content: [{ type: 'tool_use', name: 'submit_quests', input: { quests: [aiQuest()] } }]
        })

        await genReplacementQuest(user, oldQuest)

        const prompt = mockCreate.mock.calls[0][0].messages[0].content
        expect(prompt).toContain('Generate EXACTLY 1 fitness quest(s)')
        expect(prompt).toContain('ACTIVE QUEST EXERCISES TO AVOID: Bench Press (Barbell)')
        expect(prompt).not.toContain('exercise: "Bench Press", selectedEquipment: "Barbell"')
    })

    test('does not save anything when the AI returns the wrong type twice', async () => {
        mockCreate.mockResolvedValue({
            content: [{ type: 'tool_use', name: 'submit_quests', input: { quests: [aiQuest({ questType: 'volume' })] } }]
        })

        await expect(genReplacementQuest(user, oldQuest)).rejects.toThrow()
        expect(Quest.create).not.toHaveBeenCalled()
    })
})
