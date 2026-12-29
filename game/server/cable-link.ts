import type { NetworkInterfaceInfo } from 'node:os'

/** How often the relay looks at the Mac's links. */
export const CABLE_CHECK_MS = 1000
// macOS needs about 19 s of steady cable before it gives this address, so a
// loose plug has mostly been weeded out already.
const SETTLE_BEATS = 3
const RETRY_BEATS = 15
const MAX_TRIES = 2

// The iPhone's USB link has no router. macOS gives its end an address in this range, a new one each time.
const cableOnly = (address: string): boolean => address.startsWith('169.254.')

/** The Mac's own address on the cable, or null while the cable is out or still starting. */
export function cableAddress(interfaces: Record<string, NetworkInterfaceInfo[] | undefined>): string | null {
  return Object.values(interfaces).flatMap(infos => infos ?? [])
    .find(info => info.family === 'IPv4' && cableOnly(info.address))?.address ?? null
}

/** The link a connection came in on, from the Mac's end of the socket. */
export function linkName(localAddress = ''): 'cable' | 'Wi-Fi' | 'this Mac' {
  const address = localAddress.replace(/^::ffff:/, '')
  if (cableOnly(address)) return 'cable'
  return address === '::1' || address.startsWith('127.') ? 'this Mac' : 'Wi-Fi'
}

/**
 * The phone picks a link only when it connects, and stays on Wi-Fi if the cable
 * comes up later. Decides when to make it connect again. It gives up after two
 * tries: a phone set to the Mac's Wi-Fi number can never move.
 */
export class CablePreference {
  private address: string | null = null
  private beats = 0
  private tries = 0

  /** Call once per check with the cable's address and the Mac's end of the phone's socket. */
  shouldMove(cable: string | null, phone: string | null): boolean {
    if (cable !== this.address) {
      this.address = cable
      this.beats = this.tries = 0
    }
    if (!cable) return false
    this.beats++
    if (phone === null || linkName(phone) !== 'Wi-Fi' || this.tries === MAX_TRIES) return false
    if (this.beats < (this.tries ? RETRY_BEATS : SETTLE_BEATS)) return false
    this.beats = 0
    this.tries++
    return true
  }
}
