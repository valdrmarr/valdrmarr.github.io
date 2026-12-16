// No fallback to other rooms or external relays on this test server.
window.TableRooms=(()=>{
  const turnLength=15000, reactionDelay=2500;
  // Personal phrases encode only the offset from the sender's seat.
  const reactionIds = Object.freeze([
    "clap","laugh","wow","sad","think","fire","facepalm","angry","good","thanks","oops","extra","joker","again",
    "wave","like","wink","sweat","cry","devil","heart","hello","luck","wait","nice","close",
    ...["thanks","good","bravo","clever","saved","unlucky","premium"].flatMap(id=>[1,2,3].map(n=>id+"-"+n))
  ]);
  const noop=()=>{}, inactive=()=>Promise.reject(new Error("Сначала подключитесь к столу."));
  return Object.freeze({on:()=>noop,onReaction:()=>noop,saved:()=>null,react:()=>false,leave:async()=>{},
    start:inactive,setSeat:inactive,releaseOffline:inactive,act:inactive,rematch:inactive,
    presentingTurn:noop,presentTurn:noop,turnLength,reactionDelay,reactionIds});
})();
