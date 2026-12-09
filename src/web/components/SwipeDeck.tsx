import {
  motion,
  useMotionValue,
  useTransform,
  animate,
  type PanInfo,
} from 'framer-motion'
import { forwardRef, useImperativeHandle, useRef } from 'react'
import type { IssueCard } from '../../shared/types'
import { IssueCard as IssueCardComponent } from './IssueCard'

/** A deliberate drag this far decides the card. */
const SWIPE_THRESHOLD = 60
/** A quick flick only needs to travel this far. */
const FLICK_OFFSET = 30
const FLICK_VELOCITY = 250
/** Horizontal trackpad swipe distance that decides the card. */
const WHEEL_THRESHOLD = 70

const EXIT_MS = 200
const UNDO_MS = 220

export interface SwipeDeckHandle {
  triggerSwipe(direction: 'right' | 'left'): void
}

interface SwipeDeckProps {
  cards: IssueCard[]
  onSwipe: (issue: IssueCard, direction: 'right' | 'left') => void
  prefersReducedMotion: boolean
}

/**
 * One card at a time. The card you are looking at is the only one on screen, so
 * there is nothing layered behind it to drift, clip or pile up after a swipe;
 * the deck topline says what comes next instead.
 *
 * A decision can be made four ways, so the next card is never more than one
 * small gesture away: a short drag, a fast flick, a horizontal trackpad swipe,
 * or the Save/Pass buttons (plus the arrow keys handled by the page).
 */
export const SwipeDeck = forwardRef<SwipeDeckHandle | null, SwipeDeckProps>(
  function SwipeDeck({ cards, onSwipe, prefersReducedMotion }, ref) {
    const dragX = useMotionValue(0)
    const rotate = useTransform(dragX, [-220, 220], [-9, 9])
    const isDismissing = useRef(false)
    const wheelTravel = useRef(0)
    const card = cards[0]

    function dismissCard(direction: 'right' | 'left') {
      const top = cards[0]
      if (!top || isDismissing.current) return
      isDismissing.current = true
      wheelTravel.current = 0

      const targetX = direction === 'right' ? 620 : -620
      const finish = () => {
        onSwipe(top, direction)
        dragX.set(0)
        isDismissing.current = false
      }

      if (prefersReducedMotion) {
        finish()
        return
      }

      animate(dragX, targetX, { duration: EXIT_MS / 1000, ease: 'easeIn' }).then(finish, finish)
    }

    function handleDragEnd(_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) {
      const travelled = info.offset.x
      const speed = info.velocity.x
      console.log('DRAGDEBUG', JSON.stringify({ travelled, speed }))
      if (travelled > SWIPE_THRESHOLD || (travelled > FLICK_OFFSET && speed > FLICK_VELOCITY)) {
        dismissCard('right')
      } else if (travelled < -SWIPE_THRESHOLD || (travelled < -FLICK_OFFSET && speed < -FLICK_VELOCITY)) {
        dismissCard('left')
      } else {
        animate(dragX, 0, { type: 'spring', stiffness: 320, damping: 32 })
      }
    }

    // Trackpads send horizontal scroll when you swipe sideways over the card.
    // Accumulate until it is clearly a swipe, then let the reset below stop it
    // from firing twice in one gesture.
    function handleWheel(event: React.WheelEvent) {
      if (prefersReducedMotion || isDismissing.current) return
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) {
        wheelTravel.current = 0
        return
      }
      wheelTravel.current += event.deltaX
      if (Math.abs(wheelTravel.current) > WHEEL_THRESHOLD) {
        const direction = wheelTravel.current > 0 ? 'right' : 'left'
        wheelTravel.current = 0
        dismissCard(direction)
      }
    }

    useImperativeHandle(ref, () => ({
      triggerSwipe(direction: 'right' | 'left') {
        dismissCard(direction)
      },
    }))

    if (!card) return null

    return (
      <div className="card-stack">
        <motion.div
          key={card.id}
          className="card-slot"
          style={{
            x: dragX,
            rotate: prefersReducedMotion ? 0 : rotate,
          }}
          drag={prefersReducedMotion ? false : 'x'}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.85}
          onDragEnd={handleDragEnd}
          onWheel={handleWheel}
          initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.99, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: UNDO_MS / 1000, ease: [0.22, 0.61, 0.36, 1] }}
        >
          <IssueCardComponent issue={card} dragX={dragX} />
        </motion.div>
      </div>
    )
  },
)

SwipeDeck.displayName = 'SwipeDeck'
