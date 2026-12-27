/** The seven steps of every project, in order. */
export const JOURNEY_STEPS = [
  { number: 1, title: "Discover", detail: "Understand the problem and who has it" },
  { number: 2, title: "Research", detail: "See what already exists" },
  { number: 3, title: "Design", detail: "Decide what your product does" },
  { number: 4, title: "Plan", detail: "Break the product into parts" },
  { number: 5, title: "Build", detail: "Do a piece of the work of all 14 roles" },
  { number: 6, title: "Product file", detail: "Collect your work to show in interviews" },
  { number: 7, title: "Go live", detail: "If you want: put it online with an AI tool" },
] as const;

export const TOTAL_STEPS = JOURNEY_STEPS.length;
