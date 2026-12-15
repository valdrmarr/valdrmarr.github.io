// No fallback to other rooms or external relays on this test server.
window.TableRooms=(()=>{
  const turnLength=15000, reactionDelay=2500;
  const reactionIds = Object.freeze(["clap","laugh","wow","sad","think","fire","facepalm","angry","good","thanks","oops","extra","joker","again"]);
  const noop=()=>{}, inactive=()=>Promise.reject(new Error("Сначала подключитесь к столу."));
  return Object.freeze({on:()=>noop,onReaction:()=>noop,saved:()=>null,react:()=>false,leave:async()=>{},
    start:inactive,setSeat:inactive,releaseOffline:inactive,act:inactive,rematch:inactive,
    presentingTurn:noop,presentTurn:noop,turnLength,reactionDelay,reactionIds});
})();
