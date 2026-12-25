export const durations = {
  fast: 0.15,
  base: 0.25,
  slow: 0.5
};

export const easings = {
  easeOut: [0.22, 1, 0.36, 1],
  standard: [0.4, 0, 0.2, 1]
};

export const springs = {
  soft: { type: "spring", stiffness: 170, damping: 24, mass: 0.8 },
  snappy: { type: "spring", stiffness: 320, damping: 24, mass: 0.65 }
};

export const stagger = {
  tight: 0.04,
  base: 0.07,
  relaxed: 0.11
};
