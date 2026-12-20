import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

const CAMERA = require('../../assets/images/no-moments/camera.png');
const TITLE = require('../../assets/images/no-moments/title.png');
const COMPLETED = require('../../assets/images/no-moments/completed.png');
const NOTIFICATIONS = require('../../assets/images/no-moments/notifications.png');
const BOX = require('../../assets/images/find-friends/box.png'); // hand-drawn wavy box, white @ 15%

const openCamera = () => router.navigate('/(tabs)');

// Hand-drawn wavy box that opens the camera tab when tapped.
function CameraBox({ label, aspectRatio, children }: { label: string; aspectRatio: number; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the camera"
      onPress={openCamera}
      style={({ pressed }) => [styles.box, { aspectRatio }, pressed && styles.pressed]}
    >
      <Image source={BOX} style={StyleSheet.absoluteFill} contentFit="fill" />
      {children}
    </Pressable>
  );
}

// Hand-drawn empty states (white on transparent) for dark backgrounds.
export function NoMomentsYet({ caption = 'when friends share, they’ll show up here' }: { caption?: string }) {
  return (
    <View style={styles.root}>
      <CameraBox label="No moments yet" aspectRatio={900 / 444}>
        <Image source={CAMERA} style={styles.camera} contentFit="contain" />
        <Image source={TITLE} style={styles.title} contentFit="contain" />
      </CameraBox>
      <Text style={styles.caption}>{caption}</Text>
    </View>
  );
}

export function NoMomentsCompleted() {
  return (
    <View style={styles.root}>
      <CameraBox label="No moments completed" aspectRatio={1.2}>
        <Image source={COMPLETED} style={styles.completed} contentFit="contain" />
      </CameraBox>
    </View>
  );
}

const SEND_FIRST = require('../../assets/images/no-moments/send-first-moment.png'); // card incl. wavy box

// Shown once you have a friend but no Moments yet. Opens the camera.
export function SendFirstMoment() {
  return (
    <View style={styles.root}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send your first moment"
        accessibilityHint="Opens the camera"
        onPress={openCamera}
        style={({ pressed }) => [styles.sendFirst, pressed && styles.pressed]}
      >
        <Image source={SEND_FIRST} style={styles.sendFirstArt} contentFit="contain" />
      </Pressable>
    </View>
  );
}

export function NoNotificationsYet({ caption = 'Friend requests and new moments will appear here.' }: { caption?: string }) {
  return (
    <View style={styles.root} accessible accessibilityLabel={`No notifications yet. ${caption}`}>
      <Image source={NOTIFICATIONS} style={styles.notifications} contentFit="contain" />
      <Text style={styles.caption}>{caption}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignSelf: 'center', width: '100%', maxWidth: 320, alignItems: 'center', paddingTop: 36, paddingHorizontal: 16, gap: 18 },
  box: { width: '100%', maxWidth: 300, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34, gap: 12 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  camera: { width: 76, aspectRatio: 300 / 223 },
  title: { width: '100%', aspectRatio: 900 / 150 },
  completed: { width: '78%', aspectRatio: 720 / 693 },
  sendFirst: { width: '100%', maxWidth: 300 },
  sendFirstArt: { width: '100%', aspectRatio: 900 / 647 },
  notifications: { width: '82%', aspectRatio: 720 / 598 },
  caption: { color: '#8E8E93', fontSize: 16, lineHeight: 21, textAlign: 'center', marginTop: -4 },
});
