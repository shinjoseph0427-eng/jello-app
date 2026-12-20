export type ChainPromptKey = 'right_now' | 'pass_the_phone' | 'fit_check' | 'gym_check' | 'college_life' | 'no_context' | 'my_pov' | 'custom';

export type ChainPrompt = { key: ChainPromptKey; title: string; instruction: string };

export const chainPrompts: ChainPrompt[] = [
  { key: 'right_now', title: 'Right Now', instruction: 'Show exactly what is happening around you right now.' },
  { key: 'pass_the_phone', title: 'Pass the Phone', instruction: 'Uncover the camera to begin, then cover it at the end for the next person.' },
  { key: 'fit_check', title: 'Fit Check', instruction: 'Give the Thread a three-second look at today’s fit.' },
  { key: 'gym_check', title: 'Gym Check', instruction: 'Capture one honest moment from your workout.' },
  { key: 'college_life', title: 'College Life', instruction: 'Show three seconds of life on campus today.' },
  { key: 'no_context', title: 'No Context', instruction: 'Add three seconds. Explain absolutely nothing.' },
  { key: 'my_pov', title: 'My POV', instruction: 'Record what the day looks like from where you are.' },
  { key: 'custom', title: 'Custom Thread', instruction: 'Give everyone one clear thing to record.' },
];

export const chainPrompt = (key: string | undefined) => chainPrompts.find((item) => item.key === key) ?? chainPrompts[0]!;
