// RespinTokens.jsx
// The weekly respin allowance as a row of pips: filled while available, hollow once used

import { cx } from '../../utils/cx.js'

const RespinTokens = ({ respins, className }) => {
    const { remaining, limit, resetsOn } = respins
    const resetDay = new Date(resetsOn).toLocaleDateString('en-GB', { weekday: 'long' })

    return (
        <div
            role="img"
            aria-label={`${remaining} of ${limit} respins left. Resets ${resetDay}.`}
            className={cx('flex items-center justify-start gap-3 text-sm text-muted', className)}
        >
            <span aria-hidden="true">Respins</span>
            <span aria-hidden="true" className="flex items-center gap-2">
                {Array.from({ length: limit }, (_, i) => (
                    <span
                        key={i}
                        className={cx(
                            'size-3 rotate-45 rounded-[3px] border transition-colors duration-300',
                            i < remaining ? 'border-accent bg-accent' : 'border-line bg-transparent'
                        )}
                    />
                ))}
            </span>
            <span aria-hidden="true">Resets {resetDay}</span>
        </div>
    )
}

export default RespinTokens
