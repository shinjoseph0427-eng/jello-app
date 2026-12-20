export type ChainPromptKey =
  | 'life_lately' | 'in_motion' | 'pass_the_phone' | 'fit_check' | 'no_context' | 'one_good_thing'
  | 'right_now' | 'same_energy' | 'make_me_laugh' | 'gym_check' | 'college_life' | 'my_pov' | 'custom';

export type ChainPrompt = { key: ChainPromptKey; title: string; instruction: string };

// Any prompt works with Video or Loop. Older keys stay valid for existing Threads.
export const chainPrompts: ChainPrompt[] = [
  { key: 'life_lately', title: 'Life Lately', instruction: 'Show a little moment from your day.' },
  { key: 'in_motion', title: 'In Motion', instruction: 'Capture something moving.' },
  { key: 'pass_the_phone', title: 'Pass the Phone', instruction: 'Cover the camera and pass it on.' },
  { key: 'fit_check', title: 'Fit Check', instruction: 'Show what you’re wearing.' },
  { key: 'no_context', title: 'No Context', instruction: 'Record anything.' },
  { key: 'one_good_thing', title: 'One Good Thing', instruction: 'Capture something that made you happy.' },
  { key: 'right_now', title: 'Right Now', instruction: 'Show what you’re doing right now.' },
  { key: 'same_energy', title: 'Same Energy', instruction: 'Respond to the previous person’s video.' },
  { key: 'make_me_laugh', title: 'Make Me Laugh', instruction: 'Add something funny.' },
  { key: 'custom', title: 'Custom Thread', instruction: 'Create your own prompt.' },
];
const legacy: ChainPrompt[] = [
  { key: 'gym_check', title: 'Gym Check', instruction: 'Capture one honest moment from your workout.' },
  { key: 'college_life', title: 'College Life', instruction: 'Show three seconds of life on campus today.' },
  { key: 'my_pov', title: 'My POV', instruction: 'Record what the day looks like from where you are.' },
];

export const chainPrompt = (key: string | undefined) =>
  [...chainPrompts, ...legacy].find((item) => item.key === key) ?? chainPrompts[0]!;
