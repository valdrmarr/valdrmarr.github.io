"use strict";

// Dedicated worker for local opponents. Use the same rules as the table.
// Never open a room, read storage or accept an arbitrary function name.
importScripts("engine.js?v=0.7.22");
self.onmessage = ({data:{id, state, action}}) => {
  try {
    switch (action.type) {
      case "next": JokerGame.next(state); break;
      case "bid": JokerGame.bid(state, action.amount); break;
      case "play": JokerGame.play(state, action.cardId, action.mode, action.suit); break;
      default: throw new Error("Unsupported local turn");
    }
    const frames = JokerGame.takeTimeline(state);
    self.postMessage({id, state, frames});
  } catch {
    // The main thread still holds the unmodified state for synchronous recovery.
    self.postMessage({id, failed:true});
  }
};
self.postMessage({ready:true});
