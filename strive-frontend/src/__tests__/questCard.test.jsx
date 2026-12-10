import { describe, test, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'

import QuestCard from '../components/games/QuestCard.jsx'
import questReducer from '../features/quests/questSlice.js'
import questService from '../features/quests/questService.js'

afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
})

const baseQuest = {
    _id: 'q1',
    title: 'Heavy Bench',
    description: 'Press more.',
    duration: 'daily',
    questType: 'strength',
    status: 'active',
    reward: 100,
    expiry: '2026-12-11T00:00:00Z',
    progressLog: [],
    completion: { exercise: 'Bench Press', selectedEquipment: 'Barbell', weight: 60, reps: 8 }
}

const setup = (quest, respins = { used: 0, remaining: 3, limit: 3 }) => {
    const store = configureStore({
        reducer: { auth: () => ({ user: { token: 't', useImperial: false } }), quest: questReducer },
        preloadedState: {
            quest: {
                ...questReducer(undefined, { type: 'init' }),
                quests: { daily: [quest], weekly: [], monthly: [] },
                respins
            }
        }
    })

    render(
        <Provider store={store}>
            <QuestCard quest={quest} />
        </Provider>
    )

    return store
}

describe('quest respin button', () => {
    test('shows for an active quest with no progress', () => {
        setup(baseQuest)
        expect(screen.getByRole('button', { name: 'Respin Heavy Bench' })).toBeTruthy()
    })

    test.each([
        ['completed', { status: 'completed' }],
        ['has logged progress', { progressLog: [{ value: 1 }] }],
        ['has a consistency count', { completion: { currentCount: 1, targetCount: 3 }, questType: 'consistency' }]
    ])('is hidden when the quest %s', (_label, overrides) => {
        setup({ ...baseQuest, ...overrides })
        expect(screen.queryByRole('button', { name: /respin/i })).toBeNull()
    })

    test('is disabled when no respins are left', () => {
        setup(baseQuest, { used: 3, remaining: 0, limit: 3 })
        expect(screen.getByRole('button', { name: 'No respins left this week' }).disabled).toBe(true)
    })

    test('confirms inline, then swaps the quest and updates the allowance', async () => {
        const user = userEvent.setup()
        const replacement = { ...baseQuest, _id: 'q2', title: 'Fresh Quest' }
        const respin = vi.spyOn(questService, 'respinQuest').mockResolvedValue({
            quest: replacement,
            respins: { used: 1, remaining: 2, limit: 3 }
        })
        const store = setup(baseQuest)

        await user.click(screen.getByRole('button', { name: 'Respin Heavy Bench' }))
        expect(screen.getByText(/uses 1 of your 3 respins left/i)).toBeTruthy()
        expect(respin).not.toHaveBeenCalled()

        await user.click(screen.getByRole('button', { name: 'Respin' }))

        await waitFor(() => expect(respin).toHaveBeenCalledWith('q1', 't'))
        await waitFor(() => expect(store.getState().quest.quests.daily[0]._id).toBe('q2'))
        expect(store.getState().quest.respins.remaining).toBe(2)
        expect(store.getState().quest.lastRespunId).toBe('q2')
    })

    test('keeping the quest closes the confirmation without respinning', async () => {
        const user = userEvent.setup()
        const respin = vi.spyOn(questService, 'respinQuest')
        setup(baseQuest)

        await user.click(screen.getByRole('button', { name: 'Respin Heavy Bench' }))
        await user.click(screen.getByRole('button', { name: 'Keep quest' }))

        expect(respin).not.toHaveBeenCalled()
        expect(screen.queryByText(/uses 1 of your/i)).toBeNull()
        expect(screen.getByText('+100 SP')).toBeTruthy()
    })

    test('Escape closes the confirmation', async () => {
        const user = userEvent.setup()
        setup(baseQuest)

        await user.click(screen.getByRole('button', { name: 'Respin Heavy Bench' }))
        await user.keyboard('{Escape}')

        expect(screen.queryByText(/uses 1 of your/i)).toBeNull()
    })
})
