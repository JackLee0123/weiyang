/**
 * 英语动词原形还原模块 (English Verb Lemmatizer)
 * 将第三人称单数、过去式、过去分词、现在分词/进行时尽可能还原为动词原形
 */

// 不规则动词对照表：包含过去式、过去分词、不规则三单和特殊进行时 -> 动词原形
export const IRREGULAR_VERBS: Record<string, string> = {
  // be
  was: 'be',
  were: 'be',
  been: 'be',
  is: 'be',
  are: 'be',
  am: 'be',
  being: 'be',
  // have
  had: 'have',
  has: 'have',
  having: 'have',
  // do
  did: 'do',
  done: 'do',
  does: 'do',
  doing: 'do',
  // go
  went: 'go',
  gone: 'go',
  goes: 'go',
  going: 'go',
  // say
  said: 'say',
  says: 'say',
  saying: 'say',
  // get
  got: 'get',
  gotten: 'get',
  gets: 'get',
  getting: 'get',
  // make
  made: 'make',
  makes: 'make',
  making: 'make',
  // know
  knew: 'know',
  known: 'know',
  knows: 'know',
  knowing: 'know',
  // think
  thought: 'think',
  thinks: 'think',
  thinking: 'think',
  // take
  took: 'take',
  taken: 'take',
  takes: 'take',
  taking: 'take',
  // see
  saw: 'see',
  seen: 'see',
  sees: 'see',
  seeing: 'see',
  // come
  came: 'come',
  comes: 'come',
  coming: 'come',
  // give
  gave: 'give',
  given: 'give',
  gives: 'give',
  giving: 'give',
  // find
  found: 'find',
  finds: 'find',
  finding: 'find',
  // tell
  told: 'tell',
  tells: 'tell',
  telling: 'tell',
  // become
  became: 'become',
  becomes: 'become',
  becoming: 'become',
  // leave
  left: 'leave',
  leaves: 'leave',
  leaving: 'leave',
  // feel
  felt: 'feel',
  feels: 'feel',
  feeling: 'feel',
  // put
  puts: 'put',
  putting: 'put',
  // bring
  brought: 'bring',
  brings: 'bring',
  bringing: 'bring',
  // begin
  began: 'begin',
  begun: 'begin',
  begins: 'begin',
  beginning: 'begin',
  // keep
  kept: 'keep',
  keeps: 'keep',
  keeping: 'keep',
  // hold
  held: 'hold',
  holds: 'hold',
  holding: 'hold',
  // write
  wrote: 'write',
  written: 'write',
  writes: 'write',
  writing: 'write',
  // stand
  stood: 'stand',
  stands: 'stand',
  standing: 'stand',
  // hear
  heard: 'hear',
  hears: 'hear',
  hearing: 'hear',
  // let
  lets: 'let',
  letting: 'let',
  // mean
  meant: 'mean',
  means: 'mean',
  meaning: 'mean',
  // set
  sets: 'set',
  setting: 'set',
  // meet
  met: 'meet',
  meets: 'meet',
  meeting: 'meet',
  // run
  ran: 'run',
  runs: 'run',
  running: 'run',
  // pay
  paid: 'pay',
  pays: 'pay',
  paying: 'pay',
  // sit
  sat: 'sit',
  sits: 'sit',
  sitting: 'sit',
  // speak
  spoke: 'speak',
  spoken: 'speak',
  speaks: 'speak',
  speaking: 'speak',
  // lie
  lay: 'lie',
  lain: 'lie',
  lies: 'lie',
  lying: 'lie',
  // lead
  led: 'lead',
  leads: 'lead',
  leading: 'lead',
  // read
  reads: 'read',
  reading: 'read',
  // grow
  grew: 'grow',
  grown: 'grow',
  grows: 'grow',
  growing: 'grow',
  // lose
  lost: 'lose',
  loses: 'lose',
  losing: 'lose',
  // fall
  fell: 'fall',
  fallen: 'fall',
  falls: 'fall',
  falling: 'fall',
  // send
  sent: 'send',
  sends: 'send',
  sending: 'send',
  // build
  built: 'build',
  builds: 'build',
  // understand
  understood: 'understand',
  understands: 'understand',
  understanding: 'understand',
  // draw
  drew: 'draw',
  drawn: 'draw',
  draws: 'draw',
  drawing: 'draw',
  // spend
  spent: 'spend',
  spends: 'spend',
  spending: 'spend',
  // rise
  rose: 'rise',
  risen: 'rise',
  rises: 'rise',
  rising: 'rise',
  // drive
  drove: 'drive',
  driven: 'drive',
  drives: 'drive',
  driving: 'drive',
  // buy
  bought: 'buy',
  buys: 'buy',
  buying: 'buy',
  // wear
  wore: 'wear',
  worn: 'wear',
  wears: 'wear',
  wearing: 'wear',
  // choose
  chose: 'choose',
  chosen: 'choose',
  chooses: 'choose',
  choosing: 'choose',
  // seek
  sought: 'seek',
  seeks: 'seek',
  seeking: 'seek',
  // throw
  threw: 'throw',
  thrown: 'throw',
  throws: 'throw',
  throwing: 'throw',
  // catch
  caught: 'catch',
  catches: 'catch',
  catching: 'catch',
  // deal
  dealt: 'deal',
  deals: 'deal',
  dealing: 'deal',
  // win
  won: 'win',
  wins: 'win',
  winning: 'win',
  // forget
  forgot: 'forget',
  forgotten: 'forget',
  forgets: 'forget',
  forgetting: 'forget',
  // arise
  arose: 'arise',
  arisen: 'arise',
  arises: 'arise',
  arising: 'arise',
  // bear
  bore: 'bear',
  born: 'bear',
  borne: 'bear',
  bears: 'bear',
  bearing: 'bear',
  // beat
  beaten: 'beat',
  beats: 'beat',
  beating: 'beat',
  // bend
  bent: 'bend',
  bends: 'bend',
  bending: 'bend',
  // bet
  bets: 'bet',
  betting: 'bet',
  // bind
  bound: 'bind',
  binds: 'bind',
  binding: 'bind',
  // bite
  bit: 'bite',
  bitten: 'bite',
  bites: 'bite',
  biting: 'bite',
  // bleed
  bled: 'bleed',
  bleeds: 'bleed',
  bleeding: 'bleed',
  // blow
  blew: 'blow',
  blown: 'blow',
  blows: 'blow',
  blowing: 'blow',
  // break
  broke: 'break',
  broken: 'break',
  breaks: 'break',
  breaking: 'break',
  // breed
  bred: 'breed',
  breeds: 'breed',
  breeding: 'breed',
  // burn
  burnt: 'burn',
  burns: 'burn',
  burning: 'burn',
  // burst
  bursts: 'burst',
  bursting: 'burst',
  // cast
  casts: 'cast',
  casting: 'cast',
  // cling
  clung: 'cling',
  clings: 'cling',
  clinging: 'cling',
  // cost
  costs: 'cost',
  costing: 'cost',
  // creep
  crept: 'creep',
  creeps: 'creep',
  creeping: 'creep',
  // cut
  cuts: 'cut',
  cutting: 'cut',
  // dig
  dug: 'dig',
  digs: 'dig',
  digging: 'dig',
  // drink
  drank: 'drink',
  drunk: 'drink',
  drinks: 'drink',
  drinking: 'drink',
  // eat
  ate: 'eat',
  eaten: 'eat',
  eats: 'eat',
  eating: 'eat',
  // feed
  fed: 'feed',
  feeds: 'feed',
  feeding: 'feed',
  // fight
  fought: 'fight',
  fights: 'fight',
  fighting: 'fight',
  // flee
  fled: 'flee',
  flees: 'flee',
  fleeing: 'flee',
  // fly
  flew: 'fly',
  flown: 'fly',
  flies: 'fly',
  flying: 'fly',
  // forbid
  forbade: 'forbid',
  forbidden: 'forbid',
  forbids: 'forbid',
  forbidding: 'forbid',
  // forgive
  forgave: 'forgive',
  forgiven: 'forgive',
  forgives: 'forgive',
  forgiving: 'forgive',
  // freeze
  froze: 'freeze',
  frozen: 'freeze',
  freezes: 'freeze',
  freezing: 'freeze',
  // hang
  hung: 'hang',
  hangs: 'hang',
  hanging: 'hang',
  // hide
  hid: 'hide',
  hidden: 'hide',
  hides: 'hide',
  hiding: 'hide',
  // hit
  hits: 'hit',
  hitting: 'hit',
  // hurt
  hurts: 'hurt',
  hurting: 'hurt',
  // kneel
  knelt: 'kneel',
  kneels: 'kneel',
  kneeling: 'kneel',
  // lay
  laid: 'lay',
  lays: 'lay',
  laying: 'lay',
  // lean
  leant: 'lean',
  leans: 'lean',
  leaning: 'lean',
  // leap
  leapt: 'leap',
  leaps: 'leap',
  leaping: 'leap',
  // learn
  learnt: 'learn',
  learns: 'learn',
  learning: 'learn',
  // lend
  lent: 'lend',
  lends: 'lend',
  lending: 'lend',
  // light
  lit: 'light',
  lights: 'light',
  lighting: 'light',
  // ride
  rode: 'ride',
  ridden: 'ride',
  rides: 'ride',
  riding: 'ride',
  // ring
  rang: 'ring',
  rung: 'ring',
  rings: 'ring',
  ringing: 'ring',
  // sell
  sold: 'sell',
  sells: 'sell',
  selling: 'sell',
  // shake
  shook: 'shake',
  shaken: 'shake',
  shakes: 'shake',
  shaking: 'shake',
  // shine
  shone: 'shine',
  shines: 'shine',
  shining: 'shine',
  // shoot
  shot: 'shoot',
  shoots: 'shoot',
  shooting: 'shoot',
  // show
  showed: 'show',
  shown: 'show',
  shows: 'show',
  showing: 'show',
  // shut
  shuts: 'shut',
  shutting: 'shut',
  // sing
  sang: 'sing',
  sung: 'sing',
  sings: 'sing',
  singing: 'sing',
  // sink
  sank: 'sink',
  sunk: 'sink',
  sinks: 'sink',
  sinking: 'sink',
  // sleep
  slept: 'sleep',
  sleeps: 'sleep',
  sleeping: 'sleep',
  // slide
  slid: 'slide',
  slides: 'slide',
  sliding: 'slide',
  // spin
  spun: 'spin',
  spins: 'spin',
  spinning: 'spin',
  // spit
  spat: 'spit',
  spits: 'spit',
  spitting: 'spit',
  // spread
  spreads: 'spread',
  spreading: 'spread',
  // spring
  sprang: 'spring',
  sprung: 'spring',
  springs: 'spring',
  springing: 'spring',
  // steal
  stole: 'steal',
  stolen: 'steal',
  steals: 'steal',
  stealing: 'steal',
  // stick
  stuck: 'stick',
  sticks: 'stick',
  sticking: 'stick',
  // sting
  stung: 'sting',
  stings: 'sting',
  stinging: 'sting',
  // strike
  struck: 'strike',
  stricken: 'strike',
  strikes: 'strike',
  striking: 'strike',
  // swear
  swore: 'swear',
  sworn: 'swear',
  swears: 'swear',
  swearing: 'swear',
  // sweep
  swept: 'sweep',
  sweeps: 'sweep',
  sweeping: 'sweep',
  // swim
  swam: 'swim',
  swum: 'swim',
  swims: 'swim',
  swimming: 'swim',
  // swing
  swung: 'swing',
  swings: 'swing',
  swinging: 'swing',
  // teach
  taught: 'teach',
  teaches: 'teach',
  teaching: 'teach',
  // tear
  tore: 'tear',
  torn: 'tear',
  tears: 'tear',
  tearing: 'tear',
  // wake
  woke: 'wake',
  woken: 'wake',
  wakes: 'wake',
  waking: 'wake',
  // weep
  wept: 'weep',
  weeps: 'weep',
  weeping: 'weep',
  // withdraw
  withdrew: 'withdraw',
  withdrawn: 'withdraw',
  withdraws: 'withdraw',
  withdrawing: 'withdraw',
  // withhold
  withheld: 'withhold',
  withholds: 'withhold',
  withholding: 'withhold',
  // withstand
  withstood: 'withstand',
  withstands: 'withstand',
  withstanding: 'withstand',
  // overcome
  overcame: 'overcome',
  overcomes: 'overcome',
  overcoming: 'overcome',
  // undergo
  underwent: 'undergo',
  undergone: 'undergo',
  undergoes: 'undergo',
  undergoing: 'undergo',
  // undertake
  undertook: 'undertake',
  undertaken: 'undertake',
  undertakes: 'undertake',
  undertaking: 'undertake',
  // foresee
  foresaw: 'foresee',
  foreseen: 'foresee',
  foresees: 'foresee',
  foreseeing: 'foresee',
  // rebuild
  rebuilt: 'rebuild',
  rebuilds: 'rebuild',
  rebuilding: 'rebuild',
  // rewrite
  rewrote: 'rewrite',
  rewritten: 'rewrite',
  rewrites: 'rewrite',
  rewriting: 'rewrite',
  // tie
  tied: 'tie',
  ties: 'tie',
  tying: 'tie',
  // die
  died: 'die',
  dies: 'die',
  dying: 'die',
}

// 严禁误裁后缀的独立保留词白名单
export const DO_NOT_LEMMATIZE = new Set<string>([
  // 常用 -ing 独立名词/介词/固定词
  'morning', 'evening', 'ceiling', 'spring', 'ring', 'king', 'wing', 'thing',
  'sing', 'bring', 'cling', 'fling', 'sling', 'sting', 'string', 'swing',
  'wring', 'during', 'sibling', 'lightning', 'building', 'painting',
  'meaning', 'feeling', 'wedding', 'meeting', 'clothing', 'warning',
  'pudding', 'darling', 'sterling', 'underlying', 'willing', 'interesting',
  // 常用 -s / -es 独立词（非动词三单）
  'bus', 'gas', 'lens', 'focus', 'status', 'virus', 'bonus', 'crisis',
  'basis', 'thesis', 'hypothesis', 'series', 'species', 'canvas', 'news',
  'economics', 'physics', 'politics', 'mathematics', 'athletics', 'mechanics',
  'statistics', 'analysis', 'always', 'sometimes', 'perhaps', 'towards',
  'upwards', 'downwards', 'this', 'thus', 'yes', 'us', 'plus', 'minus',
  'chaos', 'across', 'unless', 'business', 'process', 'access', 'address',
  'witness', 'actress', 'princess', 'success', 'progress', 'stress',
  'press', 'guess', 'bless', 'mess', 'dress', 'loss', 'boss', 'cross',
  'class', 'grass', 'glass', 'pass', 'compass',
  // 常用 -ed 独立形容词/名词
  'red', 'bed', 'fed', 'led', 'shed', 'wed', 'need', 'feed', 'seed',
  'bleed', 'speed', 'breed', 'deed', 'proceed', 'succeed', 'exceed',
  'indeed', 'wicked', 'naked', 'sacred', 'hatred', 'hundred',
])

/**
 * 将单词尽可能转化为没有第三人称单数、过去式、过去分词、进行时的原形
 */
export function lemmatizeWord(rawWord: string): string {
  const w = rawWord.trim().toLowerCase()
  if (!w || w.length <= 2) {
    return rawWord.trim()
  }

  // 多词词组 (如 give up)
  if (w.includes(' ')) {
    const parts = w.split(' ')
    const firstLemmatized = lemmatizeWord(parts[0])
    return [firstLemmatized, ...parts.slice(1)].join(' ')
  }

  // 1. 白名单保护
  if (DO_NOT_LEMMATIZE.has(w)) {
    return w
  }

  // 2. 不规则动词精准映射
  if (IRREGULAR_VERBS[w]) {
    return IRREGULAR_VERBS[w]
  }

  // 3. 进行时 / 现在分词 (-ing) 还原
  if (w.endsWith('ing') && w.length > 4) {
    // 3.1 特殊以 -ie 结尾变为 -ying
    if (w === 'tying' || w === 'dying' || w === 'lying' || w === 'vying') {
      return w.slice(0, -4) + 'ie'
    }

    // -ying 结尾但非上面4个（如 studying, crying, denying, carrying, playing, applying）
    if (w.endsWith('ying')) {
      return w.slice(0, -3)
    }

    // 3.2 双写辅音字母 + ing (如 running->run, swimming->swim, stopping->stop, beginning->begin)
    if (w.length >= 6 && w[w.length - 4] === w[w.length - 5] && 'bdgmnprtz'.includes(w[w.length - 4])) {
      return w.slice(0, -4)
    }

    // 3.3 典型的以不发音 -e 结尾的动词加 -ing 规则还原
    if (w.endsWith('ating') && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if ((w.endsWith('izing') || w.endsWith('ising')) && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('uting') && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('ucing') && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('uding') && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('osing') && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('aging') && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('ciding') && w.length >= 7) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('viding') && w.length >= 7) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('viting') && w.length >= 7) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('quiring') && w.length >= 8) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('iving') && w.length >= 5) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('erving') && w.length >= 7) {
      return w.slice(0, -3) + 'e'
    }
    if ((w.endsWith('eiving') || w.endsWith('ieving')) && w.length >= 7) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('oving') && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('aking') && w.length >= 6) {
      return w.slice(0, -3) + 'e'
    }
    if (w.endsWith('iting') && w.length >= 6 && !'aeiou'.includes(w[w.length - 6])) {
      return w.slice(0, -3) + 'e'
    }

    // 常规动词去掉 -ing (如 working->work, reading->read, speaking->speak)
    return w.slice(0, -3)
  }

  // 4. 过去式 / 过去分词 (-ed, -d) 还原
  if (w.endsWith('ed') && w.length > 4) {
    // 4.1 -ied -> -y (studied->study, denied->deny, cried->cry, applied->apply)
    if (w.endsWith('ied')) {
      if (w === 'died' || w === 'tied' || w === 'lied') {
        return w.slice(0, -1)
      }
      return w.slice(0, -3) + 'y'
    }

    // 4.2 双写辅音 + ed (如 stopped->stop, occurred->occur, preferred->prefer, admitted->admit, dropped->drop)
    if (w.length >= 6 && w[w.length - 3] === w[w.length - 4] && 'bdgmnprtz'.includes(w[w.length - 3])) {
      return w.slice(0, -3)
    }

    // 4.3 常见的以 -e 结尾加 -d 的动词 (如 collaborated->collaborate, created->create, lived->live)
    if (w.endsWith('ated') && w.length >= 5) {
      return w.slice(0, -1)
    }
    if ((w.endsWith('ized') || w.endsWith('ised')) && w.length >= 5) {
      return w.slice(0, -1)
    }
    if (w.endsWith('uted') && w.length >= 5) {
      return w.slice(0, -1)
    }
    if (w.endsWith('uced') && w.length >= 5) {
      return w.slice(0, -1)
    }
    if (w.endsWith('uded') && w.length >= 5) {
      return w.slice(0, -1)
    }
    if (w.endsWith('osed') && w.length >= 5) {
      return w.slice(0, -1)
    }
    if (w.endsWith('aged') && w.length >= 5) {
      return w.slice(0, -1)
    }
    if ((w.endsWith('cided') || w.endsWith('vided') || w.endsWith('vited')) && w.length >= 6) {
      return w.slice(0, -1)
    }
    if (w.endsWith('quired') && w.length >= 7) {
      return w.slice(0, -1)
    }
    if ((w.endsWith('rived') || w.endsWith('vived')) && w.length >= 6) {
      return w.slice(0, -1)
    }
    if (w.endsWith('erved') && w.length >= 6) {
      return w.slice(0, -1)
    }
    if ((w.endsWith('eived') || w.endsWith('ieved')) && w.length >= 6) {
      return w.slice(0, -1)
    }
    if ((w.endsWith('oved') || w.endsWith('ived')) && w.length >= 5) {
      return w.slice(0, -1)
    }
    if (w.endsWith('aked') && w.length >= 5) {
      return w.slice(0, -1)
    }

    // 常规动词去掉 -ed (如 worked->work, abandoned->abandon, developed->develop)
    return w.slice(0, -2)
  }

  // 5. 第三人称单数 (-s, -es, -ies) 还原
  if (w.endsWith('s') && w.length > 3 && !w.endsWith('ss')) {
    // 5.1 -ies -> -y (studies->study, denies->deny, cries->cry, applies->apply)
    if (w.endsWith('ies') && w.length > 4) {
      if (
        w === 'movies' ||
        w === 'series' ||
        w === 'species' ||
        w === 'cookies' ||
        w === 'zombies' ||
        w === 'ties' ||
        w === 'dies' ||
        w === 'lies' ||
        w === 'pies'
      ) {
        return w
      }
      return w.slice(0, -3) + 'y'
    }

    // 5.2 -sses, -shes, -ches, -xes, -zes
    for (const sfx of ['shes', 'ches', 'xes', 'zes']) {
      if (w.endsWith(sfx) && w.length > sfx.length + 1) {
        return w.slice(0, -2)
      }
    }

    if (w.endsWith('sses') && w.length > 5) {
      return w.slice(0, -2)
    }

    // 5.3 -oes -> -o (goes->go, does->do, echoes->echo)
    if (w.endsWith('oes') && w.length > 4) {
      return w.slice(0, -2)
    }

    // 5.4 -ves -> -ve (leaves->leave, lives->live)
    if (w.endsWith('ves') && w.length > 4) {
      return w.slice(0, -1)
    }

    // 5.5 常规 -s 还原 (works->work, helps->help, calls->call)
    if (!w.endsWith('us') && !w.endsWith('is') && !w.endsWith('as') && !w.endsWith('os')) {
      return w.slice(0, -1)
    }
  }

  return w
}
