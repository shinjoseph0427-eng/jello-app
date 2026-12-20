import { useQuery } from '@tanstack/react-query';
import { useEventListener } from 'expo';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getChain } from '@/features/chains/api';
import { track } from '@/lib/analytics';

function Player({clips,onEnd}:{clips:{id:string;video_url?:string;display_name:string}[];onEnd:()=>void}){
  const playable=clips.filter(c=>c.video_url); const [index,setIndex]=useState(0);
  const player=useVideoPlayer(playable[0]?.video_url?{uri:playable[0].video_url}:null,p=>{p.loop=false;p.play()});
  useEventListener(player,'playToEnd',()=>{const next=index+1;if(!playable[next]?.video_url){onEnd();return;}setIndex(next);void player.replaceAsync({uri:playable[next].video_url!}).then(()=>player.play())});
  return <View style={StyleSheet.absoluteFill}><VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false}/><View style={styles.bars}>{playable.map((c,i)=><View key={c.id} style={[styles.bar,i<=index&&styles.barOn]}/>)}</View><Text style={styles.name}>{playable[index]?.display_name}</Text></View>;
}
export default function ChainPreview(){const {id}=useLocalSearchParams<{id:string}>();const {data,isLoading}=useQuery({queryKey:['chain',id],queryFn:()=>getChain(id)});const [ended,setEnded]=useState(false);const [key,setKey]=useState(0);useEffect(()=>{if(data)track('chain_previewed',{clips:data.contributions.length})},[data]);return <View style={styles.screen}>{isLoading?<ActivityIndicator color="#FFF" style={styles.loading}/>:data?.contributions.length?(ended?<Pressable style={styles.end} onPress={()=>{setEnded(false);setKey(k=>k+1)}}><Text style={styles.endTitle}>How far can 3 seconds go?</Text><Text style={styles.replay}>Watch again</Text></Pressable>:<Player key={key} clips={data.contributions} onEnd={()=>setEnded(true)}/>):<Text style={styles.empty}>No clips yet.</Text>}<SafeAreaView style={styles.close}><Pressable onPress={()=>router.back()} style={styles.closeButton}><SymbolView name="xmark" tintColor="#FFF" size={18}/></Pressable></SafeAreaView></View>}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#000'},loading:{marginTop:180},empty:{color:'#AAA',textAlign:'center',marginTop:180},bars:{position:'absolute',top:62,left:18,right:72,flexDirection:'row',gap:4},bar:{flex:1,height:3,borderRadius:2,backgroundColor:'#FFFFFF40'},barOn:{backgroundColor:'#FFF'},name:{position:'absolute',bottom:70,alignSelf:'center',color:'#FFF',fontSize:16,fontWeight:'800',backgroundColor:'#0009',paddingHorizontal:12,paddingVertical:6,borderRadius:12,overflow:'hidden'},close:{position:'absolute',right:16,top:0},closeButton:{width:44,height:44,borderRadius:22,marginTop:8,backgroundColor:'#222C',alignItems:'center',justifyContent:'center'},end:{flex:1,alignItems:'center',justifyContent:'center',padding:32,gap:20,backgroundColor:'#000'},endTitle:{color:'#FFF',fontSize:36,fontWeight:'900',textAlign:'center'},replay:{color:'#FFF',fontSize:16,fontWeight:'700'}});
