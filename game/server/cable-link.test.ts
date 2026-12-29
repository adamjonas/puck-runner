import type { NetworkInterfaceInfo } from 'node:os'
import { describe, expect, it } from 'vitest'
import { CablePreference, cableAddress, linkName } from './cable-link'

const at = (address: string, family: 'IPv4' | 'IPv6' = 'IPv4') => ({ address, family }) as NetworkInterfaceInfo
const wifi = '192.168.1.20', cable = '169.254.10.20'

describe('finding the phone cable', () => {
  it('is the Mac address on a link with no router', () => {
    expect(cableAddress({ lo0: [at('127.0.0.1')], en0: [at('fe80::1', 'IPv6'), at(wifi)], en8: [at('fe80::2', 'IPv6'), at(cable)] })).toBe(cable)
  })

  it('is absent while the cable is out or has no address yet', () => {
    expect(cableAddress({ en0: [at(wifi)], en8: undefined })).toBeNull()
    expect(cableAddress({ en0: [at(wifi)], en8: [at('fe80::2', 'IPv6')] })).toBeNull()
  })

  it('names the link a phone arrived on', () => {
    expect([cable, `::ffff:${cable}`, wifi, '127.0.0.1', '::1', undefined].map(linkName))
      .toEqual(['cable', 'cable', 'Wi-Fi', 'this Mac', 'this Mac', 'Wi-Fi'])
  })
})

describe('preferring the cable', () => {
  /** Beats, counted from one, on which the phone is told to reconnect. */
  function moves(beats: Array<[cable: string | null, phone: string | null]>): number[] {
    const preference = new CablePreference()
    return beats.flatMap(([link, phone], i) => preference.shouldMove(link, phone) ? [i + 1] : [])
  }
  const repeat = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value)

  it('moves a phone on Wi-Fi once the cable has held for three beats', () => {
    expect(moves(repeat(4, [cable, wifi]))).toEqual([3])
  })

  it('leaves the phone alone on the cable, without a cable, and when it is not connected', () => {
    expect(moves(repeat(30, [cable, cable]))).toEqual([])
    expect(moves(repeat(30, [null, wifi]))).toEqual([])
    expect(moves(repeat(30, [cable, null]))).toEqual([])
    expect(moves(repeat(30, [cable, '127.0.0.1']))).toEqual([])
  })

  it('starts the wait again when the cable drops or comes back with another address', () => {
    expect(moves([[cable, wifi], [cable, wifi], [null, wifi], [cable, wifi], [cable, wifi], ['169.254.9.9', wifi], ['169.254.9.9', wifi]])).toEqual([])
  })

  it('tries twice, well apart, then stops interrupting a phone that stays on Wi-Fi', () => {
    expect(moves(repeat(120, [cable, wifi]))).toEqual([3, 18])
  })

  it('tries again after the cable is plugged back in', () => {
    expect(moves([...repeat(60, [cable, wifi] as [string, string]), [null, wifi], ...repeat(3, [cable, wifi] as [string, string])])).toEqual([3, 18, 64])
  })
})
