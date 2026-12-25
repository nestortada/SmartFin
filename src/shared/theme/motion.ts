// Material gives the damping as a ratio; `Animated.spring` takes the coefficient, which for mass 1 is 2 × ratio × √stiffness.
function spring(dampingRatio: number, stiffness: number) {
  return { damping: 2 * dampingRatio * Math.sqrt(stiffness), mass: 1, stiffness };
}

/** Material 3 springs for `Animated.spring`. Whoever uses them skips the animation when reduced motion is on. */
export const motion = {
  /** Position and size. */
  spatial: { fast: spring(0.9, 1400), normal: spring(0.9, 700), slow: spring(0.9, 300) },
  /** Colour and opacity: they never overshoot. */
  effects: { fast: spring(1, 3800), normal: spring(1, 1600), slow: spring(1, 800) },
};
