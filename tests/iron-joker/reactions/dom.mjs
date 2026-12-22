// Only the DOM surface used by reactions.js. No browser, assets or actual timers.
export class Events {
  listeners = new Map();
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  emit(type, options = {}) {
    for (const fn of this.listeners.get(type) || []) fn({type, ...options});
  }
}

class Element extends Events {
  constructor(tag, cls = '') { super(); this.tag = tag; this.className = cls; }
  attributes = {};
  hidden = false;
  textContent = '';
  dataset = {};
  style = {setProperty(key, value) { this[key] = value; }};
  children = [];
  clientHeight = 600;
  clientWidth = 800;
  offsetWidth = 110;
  clientLeft = 0;
  clientTop = 0;
  get offsetParent() { return this.parent; }
  offsetHeight = 100;
  getBoundingClientRect() { return {left:0,top:0,bottom:600,right:800,width:800,height:600}; }
  setAttribute(key, value) { this.attributes[key] = value; }
  append(...nodes) {
    for (const n of nodes) { n.parent = this; this.children.push(n); }
  }
  remove() { this.parent.children = this.parent.children.filter(x => x !== this); this.parent = null; }
  replaceChildren(...nodes) { for (const n of this.children) n.parent = null; this.children = []; this.append(...nodes); }
  classList = {add: name => { this.className += ' '+name; }, contains: name => this.className.split(' ').includes(name)};
  matches(selector) {
    if (selector.includes(',')) return selector.split(',').some(s => this.matches(s));
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    return selector === this.tag || (selector === '[data-reaction]' && !!this.dataset.reaction);
  }
  closest(selector) {
    if (selector.split(',').some(s => this.matches(s))) return this;
    return this.parent?.closest(selector);
  }
  querySelectorAll(selector) {
    return this.children.flatMap(n => [...(n.matches(selector) ? [n] : []), ...n.querySelectorAll(selector)]);
  }
  querySelector(selector) {
    const m = /^\[data-player="(\d)"\] \.avatar$/.exec(selector);
    if (m) return this.querySelectorAll('.seat').find(n => n.dataset.player === m[1])?.querySelector('.avatar');
    return this.querySelectorAll(selector)[0];
  }
  click() {
    const path = [];
    for (let n = this; n; n = n.parent) path.push(n);
    for (const n of path) n.emit('click', {target:this, detail:1});
  }
}

export function tableDOM() {
  const document = new Events();
  const game = new Element('main'), felt = new Element('div', 'felt-body');
  game.append(felt);
  const avatars = [0,1,2,3].map(i => {
    const seat = new Element('div','seat'), avatar = new Element('div','avatar');
    seat.dataset.player = String(i);
    avatar.getBoundingClientRect = () => {
      const left = [365,20,365,710][i], top = [500,265,20,265][i];
      return {top,left,width:70,height:70,right:left+70,bottom:top+70};
    };
    avatar.append(new Element('button','portrait-action'), new Element('button','premium-crown'));
    seat.append(avatar);
    felt.append(seat);
    return avatar;
  });
  const ids = {game, 'set-intro':{hidden:true}, decision:{hidden:true}};
  Object.assign(document, {
    hidden:false, documentElement:{dataset:{}},
    getElementById: key => ids[key], createElement: tag => new Element(tag),
    // A clear field lets reactions.js place each bubble and start its own visible timer.
    querySelectorAll: selector => selector.startsWith('#game ') ? avatars : [],
    querySelector: selector => selector.startsWith('script[data-') ?
      {dataset:{relay:'https://relay.invalid', tables:'https://table.invalid'}} : null
  });
  const menu = () => felt.children.find(x => x.id === 'reactions-menu');
  function choose(seat, key) {
    if (key === 'premium') return avatars[seat].querySelector('.premium-crown').click();
    avatars[seat].querySelector('.portrait-action').click();
    const options = menu().querySelectorAll('[data-reaction]');
    const option = options.find(x => x.dataset.reaction.split('-')[0] === key);
    if (menu().hidden || !option) throw Error('No visible option for ' + key);
    option.click();
  }
  return {document, avatars, choose, menu, reader:() => felt.querySelector('.sr').textContent,
    bubble:seat => avatars[seat].querySelector('.rx-bubble')};
}
