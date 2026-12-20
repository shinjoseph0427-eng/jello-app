import { Redirect, router } from 'expo-router';
import { TERMS_OF_SERVICE_URL } from '@/constants/legal';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { TranslucentCard } from '@/components/TranslucentCard';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { getAvatarUrl, uploadAvatar } from '@/features/jello/api';
import { SettingsAction } from '@/components/SettingsAction';
import { colors, radius, space } from '@/theme/tokens';

const rows = [
  { label: 'Notifications', route: '/settings/notifications' },
  { label: 'Friends', route: '/friends' },
  { label: 'Support', route: '/support' },
  { label: 'Privacy and safety', route: '/settings/privacy' },
  { label: 'Terms of service', route: TERMS_OF_SERVICE_URL },
  { label: 'Blocked people', route: '/settings/blocked' },
  { label: 'Delete account', route: '/settings/delete-account', danger: true },
] as const;

export default function ProfileScreen() {
  const { session, loading, profile, refreshProfile, signOut } = useAuth();
  const [avatarUrl,setAvatarUrl]=useState<string|null>(null); const [uploading,setUploading]=useState(false);
  useEffect(()=>{if(profile?.avatar_path)void getAvatarUrl(profile.avatar_path).then(setAvatarUrl).catch(()=>undefined);},[profile?.avatar_path]);
  const choosePhoto=async()=>{const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsEditing:true,aspect:[1,1],quality:.8});const asset=result.assets?.[0];if(result.canceled||!asset)return;setUploading(true);try{const path=await uploadAvatar(asset.uri);setAvatarUrl(asset.uri);await refreshProfile();if(!path)throw new Error('Profile photo was not saved.');}catch(error){Alert.alert('Photo not updated',error instanceof Error?error.message:'Try again.');}finally{setUploading(false);}};
  if (loading) return null;
  if (!session) return <Redirect href="/auth/welcome" />;
  return <Screen><SettingsAction label="Back" icon="chevron.left" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} /><ScrollView contentContainerStyle={styles.content}>
    <View style={styles.header}><Pressable onPress={()=>void choosePhoto()} disabled={uploading} accessibilityLabel="Change profile photo" style={styles.avatar}>{avatarUrl?<Image source={{uri:avatarUrl}} style={[StyleSheet.absoluteFill,styles.avatarImage]} contentFit="cover"/>:<Text style={styles.avatarText}>{profile?.display_name?.[0]?.toUpperCase() ?? 'J'}</Text>}{uploading?<View style={styles.uploading}><ActivityIndicator color="#FFFFFF"/></View>:<View style={styles.cameraBadge}><SymbolView name="camera.fill" tintColor="#19171D" size={15}/></View>}</Pressable><Text style={styles.name}>{profile?.display_name ?? 'Your Jello'}</Text><Text style={styles.handle}>@{profile?.username ?? 'choose_a_username'}</Text><Pressable onPress={() => router.push({ pathname: '/onboarding/profile', params: { mode: 'edit' } })} style={styles.editButton}><Text style={styles.editText}>Edit profile</Text></Pressable></View>
    <TranslucentCard style={styles.group}>{rows.map((row) => <Pressable key={row.label} onPress={() => router.push(row.route)} style={styles.row}><Text style={[styles.rowText, 'danger' in row && row.danger && styles.danger]}>{row.label}</Text><Text style={styles.chevron}>›</Text></Pressable>)}<Pressable onPress={() => void signOut()} style={[styles.row, styles.lastRow]}><Text style={styles.rowText}>Sign out</Text><Text style={styles.chevron}>›</Text></Pressable></TranslucentCard>
    <Text style={styles.version}>Jello Thread · Development build</Text>
  </ScrollView></Screen>;
}
const styles = StyleSheet.create({ content: { padding: space.lg, paddingBottom: 120 }, header: { alignItems: 'center', paddingTop: space.md, paddingBottom: space.xl }, avatar: { width: 100, height: 100, borderRadius: 50, backgroundColor: colors.apricot, alignItems: 'center', justifyContent: 'center', overflow:'visible' }, avatarImage:{borderRadius:50}, avatarText: { color: '#FFFFFF', fontSize: 40, fontWeight: '900' }, cameraBadge:{position:'absolute',right:-2,bottom:1,width:31,height:31,borderRadius:16,backgroundColor:colors.apricot,borderWidth:3,borderColor:'#000000',alignItems:'center',justifyContent:'center'},uploading:{position:'absolute',top:0,right:0,bottom:0,left:0,borderRadius:50,backgroundColor:'#00000088',alignItems:'center',justifyContent:'center'}, name: { color: colors.text, fontSize: 28, fontWeight: '700', marginTop: 18 }, handle: { color: colors.text, fontSize: 15, marginTop: 5 }, editButton: { marginTop: 14, paddingHorizontal: 17, paddingVertical: 9, backgroundColor: colors.raised, borderRadius: radius.pill }, editText: { color: colors.text, fontSize: 14, fontWeight: '700' }, group: { marginTop: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, paddingHorizontal: 16 }, row: { minHeight: 54, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.hairline }, lastRow: { borderBottomWidth: 0 }, rowText: { color: colors.text, fontSize: 17, flex: 1 }, danger: { color: colors.text }, chevron: { color: colors.text, fontSize: 28 }, version: { color: colors.text, textAlign: 'center', fontSize: 12, marginTop: space.lg } });
