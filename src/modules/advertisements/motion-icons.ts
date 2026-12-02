/**
 * Phase C - built-in vector icons for motion `icon` layers.
 *
 * A closed set of stroke icons on a 24x24 grid. The model picks a name; it
 * never supplies SVG, so no markup or URL can enter the composition. The
 * renderer draws each path on with a stroke-dashoffset sweep, so icons animate
 * as real shapes instead of fading in as static pictures.
 */
export const MOTION_ICON_PATHS = {
    check: ['M4 12.5l5 5L20 6.5'],
    close: ['M5 5l14 14', 'M19 5L5 19'],
    plus: ['M12 4v16', 'M4 12h16'],
    'arrow-right': ['M4 12h16', 'M14 6l6 6-6 6'],
    'arrow-left': ['M20 12H4', 'M10 6l-6 6 6 6'],
    'arrow-up': ['M12 20V4', 'M6 10l6-6 6 6'],
    'arrow-down': ['M12 4v16', 'M6 14l6 6 6-6'],
    'trending-up': ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'],
    play: ['M7 4.5v15l13-7.5z'],
    star: ['M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z'],
    heart: ['M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'],
    bolt: ['M13 3L5 13.5h6L10 21l8-10.5h-6z'],
    sparkle: ['M12 3v5', 'M12 16v5', 'M3 12h5', 'M16 12h5'],
    clock: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 8v4.5l3 2'],
    bell: ['M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z', 'M10 21h4'],
    mail: ['M4 6h16v12H4z', 'M4 7l8 6 8-6'],
    phone: ['M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z'],
    chat: ['M4 5h16v11H9l-5 4z'],
    cart: ['M3 4h3l2.5 11h9.5l2-8H7', 'M10 20h.01', 'M17 20h.01'],
    gift: ['M4 10h16v10H4z', 'M3 7h18v3H3z', 'M12 7v13', 'M12 7C10 3 6 4 7.5 7', 'M12 7c2-4 6-3 4.5 0'],
    dollar: ['M12 3v18', 'M16 7.5C15 6 13.7 5.5 12 5.5c-2.2 0-4 1.1-4 3 0 4.2 8 2.3 8 6.5 0 1.9-1.8 3-4 3-1.8 0-3.3-.7-4.3-2'],
    location: ['M12 21s-6-5.6-6-10.5a6 6 0 0 1 12 0C18 15.4 12 21 12 21z', 'M12 8.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'],
    globe: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z'],
    shield: ['M12 3l7 3v5.5c0 4.4-3 7.7-7 9.5-4-1.8-7-5.1-7-9.5V6z', 'M9 12l2.2 2.2L15 10'],
    user: ['M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M4.5 20a7.5 7.5 0 0 1 15 0'],
    camera: ['M4 8h4l1.5-2h5L16 8h4v11H4z', 'M12 10.5a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z'],
    search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M16.5 16.5L21 21'],
    sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2v2', 'M12 20v2', 'M2 12h2', 'M20 12h2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
    battery: ['M3 8h15v8H3z', 'M20 11v2', 'M6 11v2', 'M9 11v2'],
    plug: ['M9 3v5', 'M15 3v5', 'M6 8h12v3a6 6 0 0 1-12 0z', 'M12 17v4'],
    leaf: ['M5 19c0-8 5-14 15-14 0 10-6 15-14 15', 'M5 19l8-8'],
    gear: ['M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M12 3v3', 'M12 18v3', 'M3 12h3', 'M18 12h3', 'M5.6 5.6l2.1 2.1', 'M16.3 16.3l2.1 2.1', 'M5.6 18.4l2.1-2.1', 'M16.3 7.7l2.1-2.1'],
    layers: ['M12 4l9 5-9 5-9-5z', 'M3 14l9 5 9-5'],
    chart: ['M4 20V4', 'M4 20h16', 'M8 16v-4', 'M12 16V8', 'M16 16v-6'],
    target: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 12h.01'],
    cloud: ['M7 18a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 9a4.5 4.5 0 0 1 0 9z'],
    home: ['M3 11l9-7.5L21 11', 'M5 10v10h14V10'],
} as const;

export type MotionIconName = keyof typeof MOTION_ICON_PATHS;

export const MOTION_ICON_NAMES = Object.keys(MOTION_ICON_PATHS) as [MotionIconName, ...MotionIconName[]];
