import { LegalPage } from '@/components/LegalPage';

const sections = [
  {
    title: 'Get help',
    paragraphs: [
      'Email jelloapp.support@gmail.com for account access, safety, privacy, groups, notification, or technical support.',
      'Include your Jello username, device model, iOS version, and a short description of what happened. Do not send passwords, Apple private keys, or authentication codes.',
    ],
  },
  {
    title: 'Safety reports',
    paragraphs: [
      'Use the in-app Report and Block controls for unwanted or harmful content. For urgent safety concerns, email jelloapp.support@gmail.com with the subject “Safety”.',
    ],
  },
  {
    title: 'Account and data',
    paragraphs: [
      'You can permanently delete your account inside Jello from Profile → Delete account. Privacy questions and data requests can also be sent to the support email above.',
    ],
  },
];

export default function SupportPage() {
  return (
    <LegalPage
      title="Jello Support"
      summary="Help with your account, moments, groups, notifications, and Rewind."
      sections={sections}
    />
  );
}
