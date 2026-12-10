import { describe, test, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

import RespinTokens from '../components/games/RespinTokens.jsx'

afterEach(cleanup)

describe('respin tokens', () => {
    test('describes the allowance and reset day for screen readers', () => {
        // 2026-12-14 is a Monday
        render(<RespinTokens respins={{ used: 1, remaining: 2, limit: 3, resetsOn: '2026-12-14T12:00:00Z' }} />)

        expect(screen.getByRole('img', { name: '2 of 3 respins left. Resets Monday.' })).toBeTruthy()
    })

    test('fills one pip per respin left', () => {
        const { container } = render(
            <RespinTokens respins={{ used: 2, remaining: 1, limit: 3, resetsOn: '2026-12-14T12:00:00Z' }} />
        )

        expect(container.querySelectorAll('.bg-accent')).toHaveLength(1)
        expect(container.querySelectorAll('.bg-transparent')).toHaveLength(2)
    })
})
