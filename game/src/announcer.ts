/**
 * Short on-screen callouts during a run, each with an optional sound effect.
 * A priority queue keeps them from overlapping. Nothing is spoken.
 */

import { playSound, type SoundName } from './audio'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface QueuedAnnouncement {
  text: string
  sound: SoundName | null
  priority: number // 1 (lowest) – 5 (highest)
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MIN_GAP_MS = 1500
const DISPLAY_DURATION_MS = 2000

// ---------------------------------------------------------------------------
// Announcer
// ---------------------------------------------------------------------------

export class Announcer {
  private queue: QueuedAnnouncement[] = []
  private current: QueuedAnnouncement | null = null
  private currentStartTime = 0
  private nextAllowedTime = 0

  announce(text: string, sound: SoundName | null, priority = 2): void {
    const entry: QueuedAnnouncement = { text, sound, priority }

    // Higher priority interrupts current
    if (this.current && priority > this.current.priority) {
      this.showAnnouncement(entry, performance.now())
      return
    }

    // Insert sorted by priority descending
    let inserted = false
    for (let i = 0; i < this.queue.length; i++) {
      if (priority > this.queue[i].priority) {
        this.queue.splice(i, 0, entry)
        inserted = true
        break
      }
    }
    if (!inserted) {
      this.queue.push(entry)
    }
  }

  update(now: number): void {
    if (this.current && now >= this.currentStartTime + DISPLAY_DURATION_MS) {
      this.current = null
    }

    if (!this.current && this.queue.length > 0 && now >= this.nextAllowedTime) {
      const next = this.queue.shift()!
      this.showAnnouncement(next, now)
    }
  }

  getCurrentText(): string | null {
    return this.current ? this.current.text : null
  }

  clear(): void {
    this.queue = []
    this.current = null
    this.currentStartTime = 0
    this.nextAllowedTime = 0
  }

  private showAnnouncement(entry: QueuedAnnouncement, now: number): void {
    this.current = entry
    this.currentStartTime = now
    this.nextAllowedTime = now + MIN_GAP_MS
    if (entry.sound) {
      playSound(entry.sound)
    }
  }
}

// ---------------------------------------------------------------------------
// Convenience helpers
// ---------------------------------------------------------------------------

const HIT_LINES = ['💥 Ouch!', '😵 Big hit!', '🧱 Boards!']

function pick(arr: string[]): string {
  return arr[Math.floor(Math.random() * arr.length)]
}

export function announceGameStart(a: Announcer): void {
  a.announce('🏒 Drop the puck!', null, 5)
}

export function announceFirstCoin(a: Announcer): void {
  a.announce('💰 Nice!', null, 2)
}

export function announceMultiplier5x(a: Announcer): void {
  a.announce('🔥 ON FIRE! 🔥', 'combo', 3)
}

export function announceCombo(a: Announcer, comboName: string): void {
  a.announce(`⚡ ${comboName}! ⚡`, null, 4)
}

export function announceHitObstacle(a: Announcer): void {
  a.announce(pick(HIT_LINES), null, 3)
}

export function announceGameOver(a: Announcer): void {
  a.announce('🏁 Game over!', null, 5)
}

export function announceNewHighScore(a: Announcer): void {
  a.announce('🏆 NEW HIGH SCORE! 🏆', 'silky_mitts', 5)
}

export function announceSpeedMilestone(a: Announcer): void {
  a.announce('⏩ Faster!', 'coin', 2)
}

export function announceLifeLost(a: Announcer): void {
  a.announce('💔 Ooof!', null, 4) // bumped priority so it shows
}

// ---------------------------------------------------------------------------
// Tutorial announcements
// ---------------------------------------------------------------------------

export function announceTutorialLanes(a: Announcer): void {
  a.announce('🏒 Switch between all 3 lanes!', null, 4)
}
export function announceTutorialObstacles(a: Announcer): void {
  a.announce('⚠️ Dodge the obstacles!', null, 4)
}
export function announceTutorialCoins(a: Announcer): void {
  a.announce('💰 Collect the coins!', null, 4)
}
export function announceTutorialStickhandling(a: Announcer): void {
  a.announce('🏒 Stickhandle for bonus points!', null, 4)
}
