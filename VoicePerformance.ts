export type VoiceMark='speechEnd'|'transcriptionEnd'|'aiStart'|'firstText'|'firstSegment'|'ttsStart'|'firstAudio'|'decoded'|'playbackStart'|'playbackEnd'|'navigationStart'|'navigationRequested';
export class VoicePerformance {
 readonly marks:Partial<Record<VoiceMark,number>>={};
 constructor(private enabled=false,private now=()=>performance.now()){}
 mark(name:VoiceMark,at?:number){if(this.enabled&&this.marks[name]===undefined)this.marks[name]=at??this.now();}
 result(){const start=this.marks.speechEnd??this.marks.aiStart??this.marks.navigationStart;return Object.fromEntries(Object.entries(this.marks).map(([k,v])=>[k,start===undefined?0:Math.round((v!-start)*10)/10]));}
}
export function latencySummary(samples:number[]){const values=samples.filter(Number.isFinite).sort((a,b)=>a-b);const n=values.length;return {samples:n,median:n?(values[Math.floor((n-1)/2)]+values[Math.ceil((n-1)/2)])/2:null,p95:n?values[Math.ceil(n*.95)-1]:null};}
// Explicit localhost opt-in only; stores durations, never transcripts or credentials.
export function developmentTimingEnabled(){try{return ['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&localStorage.getItem('elaina_performance')==='1';}catch{return false;}}
const speechLatencies:number[]=[];
export function publishTiming(timing:VoicePerformance){
 if(!developmentTimingEnabled())return;
 if(timing.marks.speechEnd!==undefined&&timing.marks.playbackStart!==undefined){speechLatencies.push(timing.marks.playbackStart-timing.marks.speechEnd);if(speechLatencies.length>100)speechLatencies.shift();}
 console.info('Elaina timing (milliseconds)',{stages:timing.result(),speechToPlayback:latencySummary(speechLatencies)});
}
