/**
 * Camera angle, in one place.
 *
 * horizon: y where the back wall meets the floor. Smaller = less sky, more floor (more top-down).
 * squash:  how round a circle on the floor looks (1 = straight from above, 0.4 = low angle).
 *          Used for shadows, portal pads, light pools, collision shapes and crowd spacing.
 *
 * The old low-angle look was roughly { horizon: 430, squash: 0.4 }.
 */
export const VIEW = {
  horizon: 250,
  squash: 0.62,
};
