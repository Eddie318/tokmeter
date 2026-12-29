// Synthetic projection. T3 includes reasoning in outputTokens.
export const time=epochMilliseconds=>({epochMilliseconds})
export function item(type,start,end){
 return {type,runId:"r",providerTurnId:"pt",parentItemId:null,status:"completed",startedAt:time(start),completedAt:time(end),messageId:"m",streaming:false}
}
export function fixture(driver="codex"){
 return {
 runs:[{id:"r",status:"completed",startedAt:time(0),completedAt:time(11000)}],
 providerThreads:[{id:"p",driver}],
 attempts:[{id:"a",runId:"r"}],
 providerTurns:[{id:"pt",providerThreadId:"p",runAttemptId:"a",startedAt:time(1000),completedAt:time(11000),status:"completed",
 turnTokenUsage:{usageScope:"main_agent",usageStatus:"complete",models:["demo"],hasSubagents:false,outputTokens:700,reasoningTokens:200}}],
 turnItems:[item("user_message",0,0),item("reasoning",1000,3000),item("command_execution",3000,6000),item("assistant_message",6000,11000),item("checkpoint",11000,11000)],
 runtimeRequests:[]}
}
