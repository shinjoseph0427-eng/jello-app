import { Redirect } from 'expo-router';

// Groups are Thread cards now: a new group is a Thread named after the team.
export default function NewGroupScreen() {
  return <Redirect href="/chains/new" />;
}
