// questController.test.js

// --------------------------------------------------
// Mock Anthropic
// --------------------------------------------------

const mockCreate = jest.fn()

jest.mock('@anthropic-ai/sdk', () => {
    return jest.fn().mockImplementation(() => ({
        messages: {
            create: mockCreate
        }
    }))
})

// --------------------------------------------------
// Mock models
// --------------------------------------------------

jest.mock('../models/questModel')
jest.mock('../models/userModel')
jest.mock('../models/workoutModel')

const Quest = require('../models/questModel')
const User = require('../models/userModel')
const Workout = require('../models/workoutModel')

const {
    getQuests,
    generateQuests
} = require('../controllers/questController')

// --------------------------------------------------
// Helpers
// --------------------------------------------------

const createRes = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
})

const createReq = (overrides = {}) => ({
    user: {
        id: 'user123'
    },
    params: {
        duration: 'daily'
    },
    ...overrides
})

const mockWorkoutQuery = (workouts = []) => {
    Workout.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
                populate: jest.fn().mockResolvedValue(workouts)
            })
        })
    })
}

const toolResponse = (quests) => ({
    content: [
        {
            type: 'tool_use',
            name: 'submit_quests',
            input: { quests }
        }
    ]
})

const mockAIResponse = (quests) => {
    mockCreate.mockResolvedValue(toolResponse(quests))
}

// --------------------------------------------------
// Test data
// --------------------------------------------------

const user = {
    _id: 'user123',
    useImperial: false
}

const workouts = [
    {
        date: new Date('2026-09-09'),
        exercises: [
            {
                exercise: {
                    name: 'Bench Press',
                    muscleGroup: 'Chest',
                    subMuscleGroup: 'Upper Chest',
                    trackingMode: 'weight_reps'
                },
                selectedEquipment: 'Barbell',
                sets: [
                    {
                        weight: 60,
                        reps: 10
                    }
                ]
            },
            {
                exercise: {
                    name: 'Bench Press',
                    muscleGroup: 'Chest',
                    subMuscleGroup: 'Upper Chest',
                    trackingMode: 'weight_reps'
                },
                selectedEquipment: 'Smith Machine',
                sets: [
                    {
                        weight: 55,
                        reps: 8
                    }
                ]
            },
            {
                exercise: {
                    name: 'Squat',
                    muscleGroup: 'Legs',
                    subMuscleGroup: 'Quads',
                    trackingMode: 'weight_reps'
                },
                selectedEquipment: 'Barbell',
                sets: [
                    {
                        weight: 80,
                        reps: 8
                    }
                ]
            }
        ]
    }
]

// --------------------------------------------------
// Tests
// --------------------------------------------------

describe('questController', () => {

    beforeEach(() => {
        jest.clearAllMocks()

        mockCreate.mockReset()

        User.findById.mockReset()
        Quest.find.mockReset()
        Quest.updateMany.mockReset()
        Quest.countDocuments.mockReset()
        Quest.insertMany.mockReset()
        Workout.find.mockReset()
    })

    describe('generateQuests', () => {

        test('rejects request when user does not exist', async () => {
            User.findById.mockResolvedValue(null)

            const req = createReq({
                params: {
                    duration: 'daily'
                }
            })

            const res = createRes()
            const next = jest.fn()

            await generateQuests(req, res, next)

            expect(User.findById).toHaveBeenCalledWith('user123')
            expect(res.status).toHaveBeenCalledWith(404)

            expect(next).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'User not found'
                })
            )

            expect(mockCreate).not.toHaveBeenCalled()
        })

        test('generates daily quests without calling the real AI', async () => {
            User.findById.mockResolvedValue(user)

            mockWorkoutQuery(workouts)

            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])

            const aiQuests = [
                {
                    title: 'Bench Press Strength',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'Hit a stronger bench press.',
                    completion: {
                        exercise: 'Bench Press',
                        selectedEquipment: 'Barbell',
                        weight: 65,
                        reps: 8
                    }
                },
                {
                    title: 'Bench Press Consistency',
                    questType: 'consistency',
                    duration: 'daily',
                    description: 'Complete a bench press workout.',
                    completion: {
                        targetCount: 1,
                        currentCount: 0,
                        filterTag: 'Bench Press'
                    }
                },
                {
                    title: 'Smith Machine Bench Strength',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'Improve your Smith machine bench.',
                    completion: {
                        exercise: 'Bench Press',
                        selectedEquipment: 'Smith Machine',
                        weight: 60,
                        reps: 8
                    }
                }
            ]

            mockAIResponse(aiQuests)

            const savedQuests = aiQuests.map((quest, index) => ({
                _id: `quest${index + 1}`,
                user: 'user123',
                ...quest
            }))

            Quest.insertMany.mockResolvedValue(savedQuests)

            const req = createReq({
                params: {
                    duration: 'daily'
                }
            })

            const res = createRes()

            await generateQuests(req, res)

            expect(User.findById).toHaveBeenCalledWith('user123')

            expect(Workout.find).toHaveBeenCalledWith({
                user: 'user123'
            })

            // The AI SDK is mocked.
            expect(mockCreate).toHaveBeenCalledTimes(1)

            expect(Quest.insertMany).toHaveBeenCalledTimes(1)
            const insertedQuests = Quest.insertMany.mock.calls[0][0]
            expect(insertedQuests[1].completion).toEqual({
                targetCount: 1,
                currentCount: 0,
                filterTag: 'Bench Press'
            })
            expect(insertedQuests[0].completion).toEqual({
                exercise: 'Bench Press',
                selectedEquipment: 'Barbell',
                weight: 65,
                reps: 8
            })
            expect(insertedQuests[2].completion).toEqual({
                exercise: 'Bench Press',
                selectedEquipment: 'Smith Machine',
                weight: 60,
                reps: 8
            })
            expect(mockCreate.mock.calls[0][0].messages[0].content)
                .toContain('selectedEquipment: "Smith Machine"')

            expect(res.status).toHaveBeenCalledWith(200)

            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'daily quests generated!',
                    quests: savedQuests
                })
            )
        })

        test('uses an equipment variant present in history for progressive quests', async () => {
            User.findById.mockResolvedValue(user)
            mockWorkoutQuery(workouts)
            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])

            mockAIResponse([
                {
                    title: 'Smith Machine Bench',
                    questType: 'progressive',
                    duration: 'weekly',
                    description: 'Beat your Smith machine bench press best.',
                    completion: {
                        exercise: 'bench press',
                        selectedEquipment: 'smith machine',
                        metric: 'max_weight',
                        baseline: 55
                    }
                },
                {
                    title: 'Weekly Volume',
                    questType: 'volume',
                    duration: 'weekly',
                    description: 'Accumulate lifting volume this week.',
                    completion: {
                        targetVolume: 1000,
                        currentVolume: 0,
                        filterTag: null
                    }
                }
            ])
            Quest.insertMany.mockResolvedValue([])

            const req = createReq({ params: { duration: 'weekly' } })
            const res = createRes()

            await generateQuests(req, res)

            const insertedQuests = Quest.insertMany.mock.calls[0][0]
            expect(insertedQuests[0].completion).toEqual({
                exercise: 'Bench Press',
                selectedEquipment: 'Smith Machine',
                metric: 'max_weight',
                baseline: 55
            })
        })

        test('does not call AI when there are no workouts', async () => {
            User.findById.mockResolvedValue(user)

            mockWorkoutQuery([])

            const req = createReq({
                params: {
                    duration: 'daily'
                }
            })

            const res = createRes()

            await expect(
                generateQuests(req, res)
            ).rejects.toThrow('No workouts found for this user')

            expect(mockCreate).not.toHaveBeenCalled()
            expect(Quest.insertMany).not.toHaveBeenCalled()
        })

        test('handles invalid AI response', async () => {
            User.findById.mockResolvedValue(user)

            mockWorkoutQuery(workouts)

            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])

            mockAIResponse([
                {
                    title: 'Invalid Quest',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'Invalid exercise.',
                    completion: {
                        exercise: 'Bench Press',
                        selectedEquipment: 'Cable Machine',
                        weight: 100,
                        reps: 5
                    }
                },
                {
                    title: 'Another Quest',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'Another quest.',
                    completion: {
                        exercise: 'Bench Press',
                        selectedEquipment: 'Barbell',
                        weight: 65,
                        reps: 8
                    }
                },
                {
                    title: 'Third Quest',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'Third quest.',
                    completion: {
                        exercise: 'Squat',
                        selectedEquipment: 'Barbell',
                        weight: 85,
                        reps: 6
                    }
                }
            ])

            const req = createReq({
                params: {
                    duration: 'daily'
                }
            })

            const res = createRes()

            await expect(
                generateQuests(req, res)
            ).rejects.toThrow('Invalid quest response')

            expect(Quest.insertMany).not.toHaveBeenCalled()
        })

        test('handles AI returning wrong number of quests', async () => {
            User.findById.mockResolvedValue(user)

            mockWorkoutQuery(workouts)

            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])

            mockAIResponse([
                {
                    title: 'Bench Press',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'Bench press quest.',
                    completion: {
                        exercise: 'Bench Press',
                        selectedEquipment: 'Barbell',
                        weight: 65,
                        reps: 8
                    }
                }
            ])

            const req = createReq({
                params: {
                    duration: 'daily'
                }
            })

            const res = createRes()

            await expect(
                generateQuests(req, res)
            ).rejects.toThrow('AI response has wrong quest count')

            expect(Quest.insertMany).not.toHaveBeenCalled()
        })

        test('rejects quests that do not match assigned types or completion constraints', async () => {
            User.findById.mockResolvedValue(user)
            mockWorkoutQuery(workouts)
            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])

            mockAIResponse([
                {
                    title: 'Bench Press',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'Bench press quest.',
                    completion: { exercise: 'Bench Press', selectedEquipment: 'Barbell', weight: '65', reps: 8 }
                },
                {
                    title: 'Squat Goal',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'A second strength quest instead of consistency.',
                    completion: { exercise: 'Squat', selectedEquipment: 'Barbell', weight: 85, reps: 6 }
                },
                {
                    title: 'Squat Strength',
                    questType: 'strength',
                    duration: 'daily',
                    description: 'Improve your squat.',
                    completion: { exercise: 'Squat', selectedEquipment: 'Barbell', weight: 85, reps: 6 }
                }
            ])

            const req = createReq()
            const res = createRes()

            await expect(generateQuests(req, res))
                .rejects
                .toThrow('Invalid quest response')

            expect(Quest.insertMany).not.toHaveBeenCalled()
        })

        test('rejects a response with no tool call before saving quests', async () => {
            User.findById.mockResolvedValue(user)
            mockWorkoutQuery(workouts)
            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])
            mockCreate.mockResolvedValue({
                content: [{ type: 'text', text: 'not a tool call' }]
            })

            await expect(generateQuests(createReq(), createRes()))
                .rejects
                .toThrow('AI response has wrong quest count')

            expect(Quest.insertMany).not.toHaveBeenCalled()
        })

        test('offers the quest tool and retries once when the quests are invalid', async () => {
            User.findById.mockResolvedValue(user)
            mockWorkoutQuery(workouts)
            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])

            const quest = (title, completion, questType = 'strength') => ({
                title,
                questType,
                duration: 'daily',
                description: 'A quest.',
                completion
            })
            const goodQuests = [
                quest('Bench Press', { exercise: 'Bench Press', selectedEquipment: 'Barbell', weight: 65, reps: 8 }),
                quest('Daily Habit', { targetCount: 1, currentCount: 0, filterTag: null }, 'consistency'),
                quest('Squat Strength', { exercise: 'Squat', selectedEquipment: 'Barbell', weight: 85, reps: 6 })
            ]
            const badQuests = [
                quest('Bad Quest', { exercise: 'Bench Press', selectedEquipment: 'Cable Machine', weight: 65, reps: 8 }),
                goodQuests[1],
                goodQuests[2]
            ]

            mockCreate
                .mockResolvedValueOnce(toolResponse(badQuests))
                .mockResolvedValueOnce(toolResponse(goodQuests))
            Quest.insertMany.mockImplementation(async docs => docs)

            const res = createRes()
            await generateQuests(createReq(), res)

            expect(mockCreate).toHaveBeenCalledTimes(2)
            expect(mockCreate.mock.calls[0][0].tools[0].name).toBe('submit_quests')
            expect(Quest.insertMany).toHaveBeenCalledTimes(1)
            expect(res.status).toHaveBeenCalledWith(200)
        })

        test('gives up after the retry if the quests are still invalid', async () => {
            User.findById.mockResolvedValue(user)
            mockWorkoutQuery(workouts)
            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])
            mockAIResponse([])

            await expect(generateQuests(createReq(), createRes()))
                .rejects
                .toThrow('AI response has wrong quest count')

            expect(mockCreate).toHaveBeenCalledTimes(2)
            expect(Quest.insertMany).not.toHaveBeenCalled()
        })

        test('does not hide other Anthropic 400 errors as credit exhaustion', async () => {
            User.findById.mockResolvedValue(user)
            mockWorkoutQuery(workouts)
            Quest.find.mockResolvedValueOnce([]).mockResolvedValueOnce([])

            const error = new Error('model: not found')
            error.status = 400
            error.error = { error: { type: 'invalid_request_error', message: 'model: not found' } }
            mockCreate.mockRejectedValue(error)

            const res = createRes()

            await expect(generateQuests(createReq({ params: { duration: 'daily' } }), res))
                .rejects.toThrow('model: not found')
            expect(res.status).not.toHaveBeenCalledWith(502)
        })

        test('refuses to generate when unexpired quests already exist for the duration', async () => {
            User.findById.mockResolvedValue(user)
            Quest.countDocuments.mockResolvedValue(3)

            const res = createRes()

            await expect(generateQuests(createReq({ params: { duration: 'daily' } }), res))
                .rejects.toThrow('You already have daily quests')
            expect(res.status).toHaveBeenCalledWith(409)
            expect(mockCreate).not.toHaveBeenCalled()
        })

        test('rejects an invalid duration', async () => {
            User.findById.mockResolvedValue(user)

            const res = createRes()

            await expect(generateQuests(createReq({ params: { duration: 'yearly' } }), res))
                .rejects.toThrow('Invalid quest duration: yearly')
            expect(res.status).toHaveBeenCalledWith(400)
        })

        test('handles Anthropic credit exhaustion', async () => {
            User.findById.mockResolvedValue(user)

            mockWorkoutQuery(workouts)

            Quest.find
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])

            const error = new Error('Bad request')

            error.status = 400
            error.error = {
                error: {
                    type: 'invalid_request_error',
                    message: 'Your credit balance is too low to access the Anthropic API.'
                }
            }

            mockCreate.mockRejectedValue(error)

            const req = createReq({
                params: {
                    duration: 'daily'
                }
            })

            const res = createRes()

            await generateQuests(req, res)

            expect(res.status).toHaveBeenCalledWith(502)

            expect(res.json).toHaveBeenCalledWith({
                message: 'Quest generation is currently unavailable'
            })

            expect(Quest.insertMany).not.toHaveBeenCalled()
        })
    })

    describe('getQuests', () => {

        test('rejects request when user does not exist', async () => {
            User.findById.mockResolvedValue(null)

            const req = createReq()
            const res = createRes()

            await expect(
                getQuests(req, res)
            ).rejects.toThrow('User not found')

            expect(User.findById).toHaveBeenCalledWith('user123')
            expect(res.status).toHaveBeenCalledWith(404)

            expect(mockCreate).not.toHaveBeenCalled()
        })

        test('returns existing quests without calling AI', async () => {
            User.findById.mockResolvedValue(user)

            Quest.updateMany.mockResolvedValue({
                modifiedCount: 0
            })

            const quests = [
                {
                    _id: 'quest1',
                    duration: 'daily',
                    status: 'active'
                },
                {
                    _id: 'quest2',
                    duration: 'weekly',
                    status: 'active'
                },
                {
                    _id: 'quest3',
                    duration: 'monthly',
                    status: 'active'
                }
            ]

            Quest.find.mockReturnValue({
                sort: jest.fn().mockResolvedValue(quests)
            })

            const req = createReq()
            const res = createRes()

            await getQuests(req, res)

            expect(User.findById).toHaveBeenCalledWith('user123')

            expect(Quest.updateMany).toHaveBeenCalledTimes(1)

            // One query for all durations, and every duration is covered
            expect(Quest.find).toHaveBeenCalledTimes(1)
            expect(Quest.countDocuments).not.toHaveBeenCalled()

            // No AI call needed.
            expect(mockCreate).not.toHaveBeenCalled()

            expect(res.status).toHaveBeenCalledWith(200)

            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
                quests: {
                    daily: [quests[0]],
                    weekly: [quests[1]],
                    monthly: [quests[2]]
                }
            }))
        })

        test('returns the quests it has when generating the missing ones fails', async () => {
            User.findById.mockResolvedValue({ _id: 'failing-user', useImperial: false })
            Quest.updateMany.mockResolvedValue({ modifiedCount: 0 })

            // Only a daily quest exists, and generating weekly/monthly fails (no workouts)
            const daily = { _id: 'quest1', duration: 'daily', status: 'active' }
            Quest.find.mockReturnValue({ sort: jest.fn().mockResolvedValue([daily]) })
            mockWorkoutQuery([])

            const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
            const res = createRes()

            await getQuests(createReq({ user: { id: 'failing-user' } }), res)

            expect(res.status).toHaveBeenCalledWith(200)
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
                quests: { daily: [daily], weekly: [], monthly: [] }
            }))
            expect(mockCreate).not.toHaveBeenCalled()

            consoleError.mockRestore()
        })

        test('does not retry a failed generation on the next request', async () => {
            User.findById.mockResolvedValue({ _id: 'cooldown-user', useImperial: false })
            Quest.updateMany.mockResolvedValue({ modifiedCount: 0 })
            Quest.find.mockReturnValue({ sort: jest.fn().mockResolvedValue([]) })
            mockWorkoutQuery([])

            const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
            const req = createReq({ user: { id: 'cooldown-user' } })

            await getQuests(req, createRes())
            const attemptsAfterFirst = Workout.find.mock.calls.length
            expect(attemptsAfterFirst).toBeGreaterThan(0)

            await getQuests(req, createRes())
            expect(Workout.find.mock.calls.length).toBe(attemptsAfterFirst)

            consoleError.mockRestore()
        })

        test('expires old quests before returning current quests', async () => {
            User.findById.mockResolvedValue(user)

            Quest.updateMany.mockResolvedValue({
                modifiedCount: 2
            })

            const quests = [
                { _id: 'quest1', duration: 'daily', status: 'active' },
                { _id: 'quest2', duration: 'weekly', status: 'active' },
                { _id: 'quest3', duration: 'monthly', status: 'active' }
            ]

            Quest.find.mockReturnValue({
                sort: jest.fn().mockResolvedValue(quests)
            })

            const req = createReq()
            const res = createRes()

            await getQuests(req, res)

            expect(Quest.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    user: 'user123',
                    status: {
                        $in: ['active', 'completed']
                    },
                    expiry: expect.any(Object)
                }),
                {
                    status: 'expired'
                }
            )

            expect(res.status).toHaveBeenCalledWith(200)

            expect(mockCreate).not.toHaveBeenCalled()
        })

        test('groups daily, weekly and monthly quests correctly', async () => {
            User.findById.mockResolvedValue(user)

            Quest.updateMany.mockResolvedValue({
                modifiedCount: 0
            })

            const dailyQuest = {
                _id: 'daily1',
                duration: 'daily',
                status: 'active'
            }

            const weeklyQuest = {
                _id: 'weekly1',
                duration: 'weekly',
                status: 'completed'
            }

            const monthlyQuest = {
                _id: 'monthly1',
                duration: 'monthly',
                status: 'active'
            }

            const quests = [
                dailyQuest,
                weeklyQuest,
                monthlyQuest
            ]

            Quest.find.mockReturnValue({
                sort: jest.fn().mockResolvedValue(quests)
            })

            const req = createReq()
            const res = createRes()

            await getQuests(req, res)

            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
                quests: {
                    daily: [dailyQuest],
                    weekly: [weeklyQuest],
                    monthly: [monthlyQuest]
                }
            }))

            expect(mockCreate).not.toHaveBeenCalled()
        })
    })
})