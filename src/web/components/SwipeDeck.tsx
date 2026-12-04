import {
  AnimatePresence,
  m,
  useMotionValue,
  useTransform,
  animate,
  type PanInfo,
} from 'framer-motion'
import { forwardRef, useImperativeHandle, useRef } from 'react'
import type { IssueCard } from '../../shared/types'
import { IssueCard as IssueCardComponent } from './IssueCard'

const SWIPE_THRESHOLD = 120

export interface SwipeDeckHandle {
  triggerSwipe(direction: 'right' | 'left'): void
}

interface SwipeDeckProps {
  cards: IssueCard[]
  onSwipe: (issue: IssueCard, direction: 'right' | 'left') => void
  prefersReducedMotion: boolean
}

export const SwipeDeck = forwardRef<SwipeDeckHandle | null, SwipeDeckProps>(
  function SwipeDeck({ cards, onSwipe, prefersReducedMotion }, ref) {
    const dragX = useMotionValue(0)
    const rotate = useTransform(dragX, [-200, 200], [-12, 12])
    const isDismissing = useRef(false)
    const visibleCards = cards.slice(0, 3)

    function dismissCard(direction: 'right' | 'left') {
      const card = cards[0]
      if (!card || isDismissing.current) return
      isDismissing.current = true

      const targetX = direction === 'right' ? 600 : -600
      const finish = () => {
        onSwipe(card, direction)
        dragX.set(0)
        isDismissing.current = false
      }

      if (prefersReducedMotion) {
        finish()
        return
      }

      animate(dragX, targetX, { duration: 0.24 }).then(finish, finish)
    }

    function handleDragEnd(_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) {
      if (info.offset.x > SWIPE_THRESHOLD) {
        dismissCard('right')
      } else if (info.offset.x < -SWIPE_THRESHOLD) {
        dismissCard('left')
      } else {
        animate(dragX, 0, { type: 'spring', stiffness: 300, damping: 30 })
      }
    }

    useImperativeHandle(ref, () => ({
      triggerSwipe(direction: 'right' | 'left') {
        dismissCard(direction)
      },
    }))

    const bgDragX0 = useMotionValue(0)
    const bgDragX1 = useMotionValue(0)
    const bgDragXValues = [bgDragX0, bgDragX1]

    if (visibleCards.length === 0) return null

    return (
      <div className="card-stack">
        <AnimatePresence initial={false}>
          {visibleCards.map((card, index) => (
            <m.div
              key={card.id}
              className="absolute inset-0"
              style={{
                x: index === 0 ? dragX : 0,
                rotate: index === 0 && !prefersReducedMotion ? rotate : 0,
                scale: 1 - index * 0.035,
                y: index * 9,
                zIndex: visibleCards.length - index,
                pointerEvents: index === 0 ? 'auto' : 'none',
              }}
              drag={index === 0 && !prefersReducedMotion ? 'x' : false}
              dragConstraints={{ left: 0, right: 0 }}
              {...(index === 0 ? { onDragEnd: handleDragEnd } : {})}
              exit={{ opacity: 0, transition: { duration: prefersReducedMotion ? 0 : 0.18 } }}
            >
              <IssueCardComponent
                issue={card}
                dragX={index === 0 ? dragX : bgDragXValues[index - 1]!}
              />
            </m.div>
          ))}
        </AnimatePresence>
      </div>
    )
  },
)

SwipeDeck.displayName = 'SwipeDeck'
