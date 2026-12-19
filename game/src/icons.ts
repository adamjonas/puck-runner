// Only static SVG goes into interface templates. Names and messages use textContent.
const paths = {
  goal: '<path d="M2 19V7Q2 5 4 5H20Q22 5 22 7V19M2 19L5 16H19L22 19"/><path stroke-width="1.25" d="M3 6L13 16M9 5L20 16M15 5L22 12M3 12L7 16M21 6L11 16M15 5L4 16M9 5L2 12M21 12L17 16"/>',
  trophy: '<path d="M6 3H18V8C18 13 15 16 12 16S6 13 6 8ZM6 5H2C2 10 4 12 7 12M18 5H22C22 10 20 12 17 12M12 16V21M7 21H17"/>',
  sound: '<path d="M3 9H7L12 5V19L7 15H3ZM16 8Q20 12 16 16M19 5Q26 12 19 19"/>',
  muted: '<path d="M3 9H7L12 5V19L7 15H3ZM16 9L22 15M22 9L16 15"/>',
  settings: '<path d="M4 6H10M14 6H20M4 12H6M10 12H20M4 18H14M18 18H20"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>',
  practice: '<path d="M4 2L13 20Q14 21 15 21H21Q23 21 22 18L21 16H15L8 2M3 19H8V21H3Z"/>',
  track: '<path d="M3 9V5Q3 3 5 3H9M15 3H19Q21 3 21 5V9M21 15V19Q21 21 19 21H15M9 21H5Q3 21 3 19V15"/><circle cx="12" cy="12" r="4"/>',
  plus: '<path d="M5 12H19M12 5V19"/>',
  close: '<path d="M6 6L18 18M18 6L6 18"/>',
  check: '<path d="M4 12L10 18L21 6"/>',
  back: '<path d="M21 12H3M11 4L3 12L11 20"/>',
  play: '<path d="M6 3L21 12L6 21Z" fill="currentColor"/>',
  replay: '<path d="M3 4V10H9M3 10A9 9 0 1 1 4 17"/>',
  phone: '<rect width="12" height="20" x="6" y="2" rx="2"/><path d="M11 18H13"/>',
  keyboard: '<rect x="1" y="5" width="22" height="14" rx="2"/><path d="M5 9H5.1M8.5 9H8.6M12 9H12.1M15.5 9H15.6M19 9H19.1M5 12H5.1M8.5 12H8.6M12 12H12.1M15.5 12H15.6M19 12H19.1M8 15H16"/>',
  coin: '<circle cx="12" cy="12" r="10" fill="#ffb416" stroke="#ffe571"/><path d="M12 5L14 10L19 10L15 13.5L16.5 19L12 16L7.5 19L9 13.5L5 10L10 10Z" fill="#fffacd" stroke="none"/>',
  bolt: '<path d="M14 2L4 14H11L10 22L20 10H13Z" fill="currentColor"/>',
  heart: '<path d="M12 21L3.7 12.7A5.5 5.5 0 0 1 11.5 5L12 5.5L12.5 5A5.5 5.5 0 0 1 20.3 12.7Z" fill="currentColor" stroke="none"/>',
  shield: '<path d="M12 2L21 5V10Q21 17 12 22Q3 17 3 10V5Z"/><path d="M8 12L11 15L16 9"/>',
  speed: '<path d="M3 17A10 10 0 1 1 21 17M12 14L17 8M3 17H21"/>',
  trash: '<path d="M3 6H21M9 6V3H15V6M5 6L6 21H18L19 6M10 10V17M14 10V17"/>',
  arrow: '<path d="M4 12H20M13 5L20 12L13 19"/>',
  handles: '<path d="M3 8H21M7 4L3 8L7 12M21 16H3M17 12L21 16L17 20"/>',
}

export function icon(name: keyof typeof paths): string {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${paths[name]}</svg>`
}
