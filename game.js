const sfxVolumes = {
  'card-select': .24, 'card-draw': .29, 'turn-end': .28, move: .31,
  attack: .48, guard: .34, hurt: .45, heal: .39, deploy: .32,
  'ui-confirm': .25, 'ui-error': .22, reward: .39, victory: .52, defeat: .47
};
const sfxPlayers = new Map();
const audioStorageKey='patch-rift-volume-v1';
const audioDefaults={music:5,effects:localStorage.getItem('patch-rift-sfx-muted')==='1'?0:75};
function loadAudioLevels(){
 try{
   const saved=JSON.parse(localStorage.getItem(audioStorageKey));
   return Object.fromEntries(Object.entries(audioDefaults).map(([key,fallback])=>[key,Number.isFinite(saved?.[key])?Math.max(0,Math.min(100,saved[key])):fallback]));
 }catch{return {...audioDefaults}}
}
const audioLevels=loadAudioLevels();
const bgmEntries=new Map();
const bgmVersion='loop2';
let activeBgm=null, audioStarted=false, bgmContext=null, bgmMix=null, bgmVoice=null;
let bgmFallbackTimer=null;
function bgmUrl(track){return 'assets/bgm/'+track+'.mp3?v='+bgmVersion}
function desiredBgm(){
 const screen=$('app').className;
 if(screen==='screen-battle')return state?.battle?.type==='boss'?'underworld':'speed';
 return ['screen-title','screen-hero','screen-end'].includes(screen)?'freezing-crisis':'confusing-maze';
}
function warmNextBgm(){
 if(!audioLevels.music||navigator.connection?.saveData||!activeBgm)return;
 const track=activeBgm.track;
 getBgmEntry(track==='freezing-crisis'?'confusing-maze':track==='confusing-maze'?(state?.floor>=5?'underworld':'speed'):'confusing-maze');
}
function prepareBgmContext(){
 if(bgmContext||location.protocol==='file:')return;
 const Context=window.AudioContext||window.webkitAudioContext;
 if(!Context)return;
 try{
   bgmContext=new Context();
   bgmMix=bgmContext.createGain();
   bgmMix.connect(bgmContext.destination);
 }catch{bgmContext=null;bgmMix=null}
}
function getBgmEntry(track){
 if(bgmEntries.has(track))return bgmEntries.get(track);
 const entry={track,buffer:null,failed:!bgmContext,offset:0,media:null,mediaGain:null};
 bgmEntries.set(track,entry);
 if(bgmContext){
   fetch(bgmUrl(track)).then(response=>{
     if(!response.ok)throw Error('BGM '+response.status);
     return response.arrayBuffer();
   }).then(bytes=>bgmContext.decodeAudioData(bytes)).then(buffer=>{
     entry.buffer=buffer;
     if(activeBgm===entry)syncBgm();
   }).catch(()=>{
     entry.failed=true;
     if(activeBgm===entry)syncBgm();
   });
 }
 return entry;
}
function stopBgm(){
 clearTimeout(bgmFallbackTimer);
 bgmFallbackTimer=null;
 if(!activeBgm)return;
 if(bgmVoice){
   const {source,gain,startedAt,offset}=bgmVoice;
   activeBgm.offset=(offset+Math.max(0,bgmContext.currentTime-startedAt))%source.buffer.duration;
   source.stop();
   source.disconnect();
   gain.disconnect();
   bgmVoice=null;
 }else if(activeBgm.media){
   activeBgm.offset=activeBgm.media.currentTime;
 }
 activeBgm.media?.pause();
}
function startBgmBuffer(entry){
 if(bgmVoice)return;
 const source=bgmContext.createBufferSource(),gain=bgmContext.createGain();
 source.buffer=entry.buffer;
 source.loop=true; // Wrap decoded samples without seeking the media stream.
 source.loopEnd=entry.buffer.duration;
 source.connect(gain).connect(bgmMix);
 const media=entry.media,streaming=media&&!media.paused&&media.readyState>=2;
 const offset=(streaming?media.currentTime:entry.offset)%entry.buffer.duration;
 const now=bgmContext.currentTime;
 source.start(now,offset);
 bgmVoice={source,gain,startedAt:now,offset};
 if(!streaming){media?.pause();return}
 if(!entry.mediaGain){media.pause();return}
 const end=now+.09;
 gain.gain.setValueAtTime(0,now);
 gain.gain.linearRampToValueAtTime(1,end);
 entry.mediaGain.gain.cancelScheduledValues(now);
 entry.mediaGain.gain.setValueAtTime(entry.mediaGain.gain.value,now);
 entry.mediaGain.gain.linearRampToValueAtTime(0,end);
 setTimeout(()=>{if(bgmVoice?.source===source)media.pause()},115);
}
function startBgmStream(entry){
 if(activeBgm!==entry||!audioStarted||!audioLevels.music||bgmVoice)return;
 if(!entry.media){
   const player=entry.media=new Audio(bgmUrl(entry.track));
   player.loop=true;
   player.addEventListener('canplay',()=>{if(activeBgm===entry)warmNextBgm()},{once:true});
   if(bgmContext?.state==='running'){
     try{
       const input=bgmContext.createMediaElementSource(player);
       entry.mediaGain=bgmContext.createGain();
       input.connect(entry.mediaGain).connect(bgmMix);
     }catch{entry.mediaGain=null}
   }
 }
 if(entry.mediaGain){
   entry.mediaGain.gain.cancelScheduledValues(bgmContext.currentTime);
   entry.mediaGain.gain.value=1;
 }else entry.media.volume=audioLevels.music/100;
 if(entry.media.paused)entry.media.play().catch(()=>{});
}
function syncBgm(){
 if(typeof Audio==='undefined')return;
 if(!audioLevels.music){stopBgm();return}
 prepareBgmContext();
 const track=desiredBgm();
 if(activeBgm?.track!==track){stopBgm();activeBgm=getBgmEntry(track)}
 if(bgmMix)bgmMix.gain.value=audioLevels.music/100;
 if(activeBgm.buffer)warmNextBgm();
 if(!audioStarted)return;
 if(activeBgm.buffer&&bgmContext?.state==='running'){
   clearTimeout(bgmFallbackTimer);
   bgmFallbackTimer=null;
   startBgmBuffer(activeBgm);
 }else if(activeBgm.failed||!bgmContext||activeBgm.media){
   startBgmStream(activeBgm);
 }else if(bgmFallbackTimer===null){
   const pending=activeBgm;
   bgmFallbackTimer=setTimeout(()=>{
     bgmFallbackTimer=null;
     startBgmStream(pending);
   },450);
 }
}
function startAudio(){
 if(!audioLevels.music){audioStarted=true;return}
 if(typeof Audio==='undefined')return;
 prepareBgmContext();
 if(audioStarted&&(!bgmContext||bgmContext.state==='running'))return;
 audioStarted=true;
 if(bgmContext&&bgmContext.state!=='running'){
   bgmContext.resume().then(syncBgm).catch(()=>{if(activeBgm)startBgmStream(activeBgm)});
 }
 syncBgm();
}
function setAudioLevel(channel,value){
 audioLevels[channel]=Math.max(0,Math.min(100,value));
 localStorage.setItem(audioStorageKey,JSON.stringify(audioLevels));
 for(const [id,player] of sfxPlayers){
   player.volume=sfxVolumes[id]*audioLevels.effects/100;
   if(!audioLevels.effects)player.pause();
 }
 syncBgm();
 if(channel==='music'&&audioLevels.music&&bgmContext?.state==='suspended')startAudio();
}
function openAudioSettings(){
 openModal(`<h2>音量設定</h2><div class="audio-settings">${[['music','BGM'],['effects','効果音']].map(([channel,label])=>`<label for="volume-${channel}">${label}</label><input id="volume-${channel}" name="${channel}" type="range" min="0" max="100" value="${audioLevels[channel]}" aria-label="${label}"><output id="volume-${channel}-value" for="volume-${channel}">${audioLevels[channel]}%</output>`).join('')}</div>`);
 for(const channel of ['music','effects']){
   const input=$('volume-'+channel);
   input.oninput=()=>{
     setAudioLevel(channel,Number(input.value));
     $('volume-'+channel+'-value').textContent=audioLevels[channel]+'%';
   };
   if(channel==='effects')input.onchange=()=>playSfx('ui-confirm');
 }
}

function playSfx(id) {
  if (!audioLevels.effects || typeof Audio === 'undefined') return;
  let player = sfxPlayers.get(id);
  if (!player) {
    player = new Audio('assets/sfx/' + id + '.wav');
    player.volume = sfxVolumes[id]*audioLevels.effects/100;
    sfxPlayers.set(id, player);
  }
  // Multiple targets resolved together share a single cue.
  if (!player.paused && player.currentTime < .07) return;
  player.currentTime = 0;
  player.play().catch(() => {});
}

/* PATCH//RIFT: original card roguelike prototype. All state is saved locally. */
const $=id=>document.getElementById(id);
const ELEMENT={fire:'炎',water:'水',bolt:'雷',wood:'木',neutral:'無'};
const ADV={fire:'wood',wood:'bolt',bolt:'water',water:'fire'};
const CARD={
 strike:{name:'ストライク',el:'neutral',role:'攻撃',cost:1,damage:6,pattern:'line3',text:'前方3マスの直線に6ダメージ。'},
 defend:{name:'防御',el:'neutral',role:'防御',cost:1,guard:7,text:'ガードを7得る。'},
 barrier:{hero:'female',art:'assets/cards/barrier.webp',name:'バリア',el:'water',role:'防御',cost:1,family:'shield',guard:7,charge:1,text:'ガードを7得る。チャージ+1。'},
};

const HEROES={
 male:{name:'データ剣士',summary:'ソードで連撃、片手銃でリロード射撃',starter:['twin_cut','packet_shot','quick_reload'],styles:['sword','gun']},
 female:{name:'ネットワーク制御士',summary:'シールドで反撃、メックでマスに設置',starter:['charge_wall','return_wave','deploy_drone'],styles:['shield','mech']}
};
const HERO_STYLES={
 base:{name:'デフォルト'},
 sword:{name:'ソードスタイル',effect:'ソードの攻撃ダメージ+2。1コスト以下のソードはさらに3ダメージの追撃。'},
 gun:{name:'ガンスタイル',effect:'ガンの装填射撃ボーナスが+2から+4に上がる。'},
 shield:{name:'シールドスタイル',effect:'シールドカードのガード+2、得るチャージが2倍。ガードで防いだダメージ分もチャージする。'},
 mech:{name:'メックスタイル',effect:'砲台の射撃+2、ガードドローンのガードが4から6、ブーストチップの射撃強化が+3から+4に上がる。'},
 bug:{name:'バグスタイル',effect:'手札のコストが0〜3に変動し、移動先がランダム'},
 shadow:{name:'シャドースタイル',effect:'自陣内をカード消費なしで移動。2コスト以上のカードのみ使用可'}
};
Object.assign(CARD,{
 twin_cut:{hero:'male',family:'sword',name:'ダブルスラッシュ',el:'neutral',role:'攻撃',cost:1,damage:5,pattern:'line3',text:'前方3マスに5ダメージ。'},
 packet_shot:{hero:'male',family:'gun',name:'ライトニングショット',el:'bolt',role:'攻撃',cost:1,damage:6,pattern:'line5',text:'前方5マスに6ダメージ。装填済みなら弾を1発消費し、威力+2。'},
 quick_reload:{hero:'male',family:'gun',name:'リロード',el:'neutral',role:'支援',cost:0,reload:true,draw:1,text:'弾を3発装填。カードを1枚引く。'},
 charge_wall:{hero:'female',family:'shield',name:'チャージシールド',el:'water',role:'防御',cost:1,guard:8,charge:2,text:'ガードを8得る。チャージ+2。'},
 return_wave:{hero:'female',family:'shield',name:'カウンターウェーブ',el:'bolt',role:'攻撃',cost:2,counter:true,damage:7,pattern:'wide',text:'前方3列に7ダメージ。チャージを全消費して威力に加算。'},
 deploy_drone:{hero:'female',family:'mech',name:'セントリー',el:'neutral',role:'支援',cost:2,deploy:true,text:'選んだ自陣マスにドローンを設置。ターン終了時に同じ行へ3ダメージ。'},
 quick_edge:{hero:'male',family:'sword',art:'assets/cards/quick_edge.webp',name:'クイックスラッシュ',el:'bolt',cost:0,role:'攻撃',damage:3,pattern:'line3',exhaust:true,text:'前方3マスに3ダメージ。使用後は廃棄。'},
 wave_edge:{hero:'male',family:'sword',art:'assets/cards/wave_edge.webp',name:'ウェーブスラッシュ',el:'water',cost:1,role:'攻撃',damage:5,pattern:'cross',draw:1,text:'前方の十字範囲に5ダメージ。1枚引く。'},
 heat_edge:{hero:'male',family:'sword',art:'assets/cards/heat_edge.webp',name:'フレイムソード',el:'fire',cost:2,role:'攻撃',damage:13,pattern:'line3',text:'前方3マスに13ダメージ。'},
 scatter_shot:{hero:'male',family:'gun',art:'assets/cards/scatter_shot.webp',name:'スプレッドショット',el:'neutral',cost:1,role:'攻撃',damage:4,pattern:'square2',text:'前方2×2マスに4ダメージ。装填済みなら弾を1発消費し、威力+2。'},
 cover_reload:{hero:'male',family:'gun',art:'assets/cards/cover_reload.webp',name:'ガードリロード',el:'water',cost:1,role:'防御',guard:7,reload:true,text:'ガードを7得る。弾を3発装填。'},
 ignition_shot:{hero:'male',family:'gun',art:'assets/cards/ignition_shot.webp',name:'フレイムショット',el:'fire',cost:2,role:'攻撃',damage:10,pattern:'line5',text:'前方5マスに10ダメージ。装填済みなら弾を1発消費し、威力+2。'},
 capture_guard:{hero:'female',family:'shield',art:'assets/cards/capture_guard.webp',name:'チャージガード',el:'neutral',cost:1,role:'防御',guard:5,charge:3,text:'ガードを5得る。チャージ+3。'},
 rebound:{hero:'female',family:'shield',art:'assets/cards/rebound.webp',name:'カウンターショット',el:'bolt',cost:1,role:'攻撃',damage:4,counter:true,pattern:'line5',text:'前方5マスに4ダメージ。チャージを全消費して威力に加算。'},
 fortress_guard:{hero:'female',family:'shield',art:'assets/cards/fortress_guard.webp',name:'ヘビーガード',el:'wood',cost:2,role:'防御',guard:15,charge:4,text:'ガードを15得る。チャージ+4。'},
 heavy_sentry:{hero:'female',family:'mech',art:'assets/cards/heavy_sentry.webp',name:'ヘビーセントリー',el:'fire',cost:3,role:'支援',deploy:'heavy',text:'自陣に砲台を設置。ターン終了時に同じ行へ5ダメージ。'},
 ward_drone:{hero:'female',family:'mech',art:'assets/cards/ward_drone.webp',name:'ガードドローン',el:'water',cost:2,role:'支援',deploy:'ward',text:'自陣に設置。ターン終了時、同じ行にいると次ターンにガード4。'},
 overclock_drone:{hero:'female',family:'mech',art:'assets/cards/overclock_drone.webp',name:'ブーストチップ',el:'bolt',cost:1,role:'支援',deviceBoost:3,text:'次のターン終了時、砲台の射撃威力+3。'},
 breach_slash:{hero:'male',family:'sword',art:'assets/cards/breach_slash.webp',name:'ブレイクスラッシュ',el:'neutral',cost:1,role:'攻撃',damage:4,pattern:'line3',expose:2,text:'前方3マスに4ダメージ。命中後に脆弱2。'},
 edge_relay:{hero:'male',family:'sword',art:'assets/cards/edge_relay.webp',name:'ソードチャージ',el:'water',cost:1,role:'支援',swordBoost:4,draw:1,text:'次のソード攻撃+4。1枚引く。'},
 reserve_mag:{hero:'male',family:'gun',art:'assets/cards/reserve_mag.webp',name:'スペアマガジン',el:'neutral',cost:1,role:'支援',reload:true,spareShot:true,text:'弾を3発装填。次の装填射撃は弾を消費しない。'},
 execution_round:{hero:'male',family:'gun',art:'assets/cards/execution_round.webp',name:'ロックオンショット',el:'fire',cost:2,role:'攻撃',damage:7,pattern:'line5',exposedBonus:4,text:'前方5マスに7ダメージ。脆弱な敵に威力+4。装填で威力+2。'},
 guard_echo:{hero:'female',family:'shield',art:'assets/cards/guard_echo.webp',name:'ガードチャージ',el:'water',cost:1,role:'防御',guard:3,guardToCharge:true,text:'今のガードの半分をチャージ（切り捨て、上限6）。ガードを3得る。'},
 charge_vent:{hero:'female',family:'shield',art:'assets/cards/charge_vent.webp',name:'チャージバリア',el:'neutral',cost:1,role:'防御',guard:4,chargeToGuard:true,text:'ガードを4得る。チャージを全消費し、その分ガードを追加。'},
 relay_turret:{hero:'female',family:'mech',art:'assets/cards/relay_turret.webp',name:'ジャマーセントリー',el:'bolt',cost:2,role:'支援',deploy:'jammer',text:'自陣に設置。ターン終了時、同じ行に2ダメージと弱体1。'},
 fire_command:{hero:'female',family:'mech',art:'assets/cards/fire_command.webp',name:'ファイアコマンド',el:'fire',cost:1,role:'防御',guard:3,fireCommand:true,text:'ガードを3得る。設置済みの砲台が今すぐ射撃。'},
 water_sword:{hero:'male',family:'sword',art:'assets/cards/water_sword.webp',name:'ウォーターソード',el:'water',cost:1,role:'攻撃',damage:7,pattern:'line3',text:'前方3マスに7ダメージ。'},
 lightning_sword:{hero:'male',family:'sword',art:'assets/cards/lightning_sword.webp',name:'ライトニングソード',el:'bolt',cost:1,role:'攻撃',damage:5,pattern:'cross',text:'前方の十字範囲に5ダメージ。'},
 wood_sword:{hero:'male',family:'sword',art:'assets/cards/wood_sword.webp',name:'ウッドソード',el:'wood',cost:1,role:'攻撃',damage:6,pattern:'line3',weak:1,text:'前方3マスに6ダメージ。命中後に弱体1。'},
 element_blade:{hero:'male',family:'sword',art:'assets/cards/element_blade.webp',name:'エレメントブレード',el:'neutral',cost:2,role:'攻撃',damage:32,pattern:'enemyfield',synthesis:true,text:'敵陣全体に32ダメージ。'},
 rail_burst:{hero:'male',family:'gun',art:'assets/cards/rail_burst.webp',name:'レールバースト',el:'bolt',cost:2,role:'攻撃',damage:15,pattern:'line5',reload:true,synthesis:true,text:'前方5マスに15ダメージ。射撃後に弾を3発装填。'},
 aegis_counter:{hero:'female',family:'shield',art:'assets/cards/aegis_counter.webp',name:'イージスカウンター',el:'water',cost:2,role:'攻撃',damage:14,pattern:'wide',counter:true,guard:7,synthesis:true,text:'前方3列に14ダメージ。全チャージを威力に加算し、ガード7。'},
 edge_tactics:{hero:'male',family:'sword',art:'assets/cards/edge_relay.webp',name:'剣士の構え',el:'neutral',cost:1,role:'防御',guard:5,swordBoost:3,text:'ガードを5得る。次のソード攻撃+3。'},
 tactical_cache:{hero:'male',family:'gun',art:'assets/cards/reserve_mag.webp',name:'タクティカルキャッシュ',el:'bolt',cost:1,role:'支援',spell:true,reload:true,energy:1,text:'弾を3発装填。マナを1回復。'},
 repair_protocol:{hero:'male',family:'sword',art:'assets/cards/repair.webp',name:'セルフリペア',el:'wood',cost:2,role:'支援',spell:true,heal:5,text:'HPを5回復。'},
 charge_relay:{hero:'female',family:'shield',art:'assets/cards/guard_echo.webp',name:'チャージリレー',el:'bolt',cost:1,role:'支援',charge:2,draw:1,text:'チャージ+2。カードを1枚引く。'},
 renewal_field:{hero:'female',family:'shield',art:'assets/cards/repair.webp',name:'再生フィールド',el:'wood',cost:2,role:'支援',spell:true,heal:4,guard:4,text:'HPを4回復。ガードを4得る。'},
 system_sync:{hero:'female',family:'mech',art:'assets/cards/overclock_drone.webp',name:'システム同期',el:'bolt',cost:1,role:'支援',spell:true,deviceBoost:2,draw:1,text:'次の砲台射撃の威力+2。カードを1枚引く。'},
 force_edge:{hero:'male',family:'sword',art:'assets/cards/breach_slash.webp',name:'フォースエッジ',el:'neutral',cost:1,role:'攻撃',damage:5,pattern:'line3',knockback:true,text:'前方3マスに5ダメージ。HPに命中した敵を奥へ1マス押す。'},
 repulse_wave:{hero:'female',family:'shield',art:'assets/cards/rebound.webp',name:'リパルスウェーブ',el:'water',cost:1,role:'攻撃',damage:5,pattern:'line3',knockback:true,text:'前方3マスに5ダメージ。HPに命中した敵を奥へ1マス押す。'},
 arc_edge:{hero:'male',family:'sword',art:'assets/cards/lightning_sword.webp',name:'アークエッジ',el:'bolt',cost:1,role:'攻撃',damage:6,pattern:'cross',weak:1,text:'前方の十字範囲に6ダメージ。弱体1。'},
 pulse_round:{hero:'male',family:'gun',art:'assets/cards/scatter_shot.webp',name:'パルス弾',el:'water',cost:1,role:'攻撃',damage:6,pattern:'line5',text:'前方5マスに6ダメージ。装填で威力+2。'},
 capacitor_wall:{hero:'female',family:'shield',art:'assets/cards/charge_vent.webp',name:'蓄電ウォール',el:'bolt',cost:1,role:'防御',guard:6,charge:2,text:'ガードを6得る。チャージ+2。'},
 thermal_sentry:{hero:'female',family:'mech',art:'assets/cards/relay_turret.webp',name:'サーマルセントリー',el:'fire',cost:2,role:'支援',deploy:'heavy',text:'自陣に砲台を設置。ターン終了時、同じ行に5ダメージ。'},
 storm_cleave:{hero:'male',family:'sword',art:'assets/cards/thunder.webp',name:'ストームクリーヴ',el:'bolt',cost:2,role:'攻撃',damage:17,pattern:'cross',expose:2,synthesis:true,text:'前方の十字範囲に17ダメージ。脆弱2。'},
 pulse_cannon:{hero:'male',family:'gun',art:'assets/cards/rail_burst.webp',name:'パルスキャノン',el:'water',cost:2,role:'攻撃',damage:13,pattern:'line5',reload:true,spareShot:true,synthesis:true,text:'前方5マスに13ダメージ。弾を3発装填し、次の装填射撃は弾を消費しない。'},
 capacitor_aegis:{hero:'female',family:'shield',art:'assets/cards/fortress_guard.webp',name:'蓄電イージス',el:'bolt',cost:1,role:'防御',guard:13,charge:5,synthesis:true,text:'ガードを13得る。チャージ+5。'},
 thermal_salvo:{hero:'female',family:'mech',art:'assets/cards/fire_command.webp',name:'サーマルサルヴォ',el:'fire',cost:1,role:'防御',guard:7,fireCommand:true,deviceBoost:3,synthesis:true,text:'ガードを7得る。設置済みの砲台が威力+3で今すぐ射撃。'}
});
const heroId=()=>state?.hero||'male';
const heroStyle=()=>specialStyle()?.kind==='bug'?'bug':specialStyle()?.kind==='shadow'?'shadow':state?.style?.form||'base';
const cardAllowed=c=>heroStyle()!=='shadow'||cardCost(c)>=2;
const ownCells=[0,1,2,6,7,8,12,13,14];
let heroMotion=null;
function animateHero(name,from=null){
 const to=playerCell();
 if(name==='move'&&from!==null){battleEffect(from,'dash-out');battleEffect(to,'arrival');}
 heroMotion={name,x:from===null?0:(from%6-to%6)*66,y:from===null?0:(Math.floor(from/6)-Math.floor(to/6))*43};
}
const heroActionPoses={
 male:{sword:['sword-ready','sword-cut'],gun:['gun-recoil'],reload:['gun-reload']},
 female:{shield:['shield-ready','shield-block'],mech:['mech-deploy'],hurt:['hurt']}
};
document.addEventListener('animationend',event=>{
 if(event.pseudoElement||!event.target.classList?.contains('hero-pose'))return;
 const token=event.target.closest('.hero-token');
 if(token&&token.dataset.motion!=='idle'){
   token.dataset.motion='idle';
   event.target.src=token.dataset.restSrc;
 }
});
const preloadedHeroPoses=new Map();
document.addEventListener('load',event=>{
 if(event.target.classList?.contains('hero-idle-sprite'))event.target.parentElement.classList.add('idle-loaded');
},true);
function preloadHeroPoses(hero){
 if(typeof Image==='undefined'||preloadedHeroPoses.has(hero))return;
 const paths=Object.values(heroActionPoses[hero]).flat().map(frame=>'assets/heroes/actions/'+hero+'-'+frame+'.webp');
 preloadedHeroPoses.set(hero,paths.map(src=>{const image=new Image();image.src=src;return image}));
}
function heroToken(){
 const hero=heroId(),form=heroStyle(),motion=heroMotion;
 const hue={fire:-138,water:18,bolt:85,wood:-62}[state.style?.el]||0;
 const special=form==='bug'||form==='shadow';
 const frames=special?null:heroActionPoses[hero][motion?.name];
 const rest=`assets/heroes/${hero}-${form}.png`;
 const art=frame=>`assets/heroes/actions/${hero}-${frame}.webp`;
 const alternate=frames?.[1]?`<img class="hero-pose-secondary" alt="" src="${art(frames[1])}">`:'';
 const allowsIdle=typeof matchMedia==='undefined'||!matchMedia('(prefers-reduced-motion: reduce)').matches;
 const idle=allowsIdle?`<img class="hero-idle-sprite" alt="" src="assets/heroes/idle/${hero}-${form}.webp">`:'';
 return `<span class="hero-token ${alternate?'hero-two-pose':''}" aria-label="${HEROES[hero].name}・${HERO_STYLES[form].name}" data-rest-src="${rest}" data-motion="${motion?.name||'idle'}" style="--hero-hue:${special?0:hue}deg;--move-x:${motion?.x||0}%;--move-y:${motion?.y||0}%"><img class="hero-pose" alt="" src="${frames?art(frames[0]):rest}">${alternate}${idle}</span>`;
}
function renderHeroSelect(){
 enterScreen('hero');
 const choices=Object.entries(HEROES).map(([id,hero])=>`
   <label class="launch-choice launch-choice-${id}">
     <input type="radio" name="hero" value="${id}" required ${id==='male'?'checked':''}>
     <img src="assets/heroes/select-${id}.png" alt="">
     <span class="launch-profile"><strong>${hero.name}</strong><span>${hero.summary}</span>
       <span class="launch-starters">初期専用カード
         <span>${hero.starter.map(card=>`<span>${CARD[card].name}</span>`).join('')}</span>
       </span>
     </span>
   </label>`).join('');
 $('app').innerHTML=`<section class="launch-select">
   <h1>キャラクター選択</h1>
   <form id="launchForm">
     <fieldset aria-label="出撃するキャラクター">${choices}</fieldset>
     <div class="launch-actions"><button type="button" class="ghost" data-action="to-title">← タイトルに戻る</button>
       <button class="btn launch-primary" type="submit">出撃する <span aria-hidden="true">→</span></button></div>
   </form>
 </section>`;
 $('launchForm').onsubmit=event=>{
   event.preventDefault();
   const hero=new FormData(event.currentTarget).get('hero');
   if(Object.hasOwn(HEROES,hero)){playSfx('ui-confirm');newRun(hero)}
 };
}
function deviceAt(cell){return state.battle.devices?.some(device=>device.cell===cell)}
function droneVolley(includeWard=true){
 const b=state.battle, bonusDamage=b.deviceBoost||0, mech=heroStyle()==='mech';
 const hit=new Set();
 for(const device of b.devices||[]){
   const row=Math.floor(device.cell/6);
   if(device.kind==='ward'){
     if(includeWard&&Math.floor(playerCell()/6)===row)b.wardGuard=(b.wardGuard||0)+(mech?6:4);
     continue;
   }
   const amount=(mech?5:3)+(device.kind==='heavy'?2:device.kind==='jammer'?-1:0)+bonusDamage;
   battleEffect(device.cell,'emitter');
   for(const e of b.enemies.filter(e=>e.hp>0&&Math.floor(enemyCell(e)/6)===row)){
     if(hitEnemy(e,amount,'セントリー','shot'))hit.add(e);
     if(device.kind==='jammer'&&e.hp>0)e.weak++;
   }
 }
 for(const e of [...hit].sort((a,b)=>b.pos-a.pos))recoilEnemy(e,1);
 b.deviceBoost=0;
}
function hitEnemy(enemy,amount,label,kind='impact'){
 const loss=Math.max(0,amount-enemy.guard);
 enemy.guard=Math.max(0,enemy.guard-amount);
 enemy.hp-=loss;
 battleEffect(enemyCell(enemy),loss?kind:'guard',loss?`−${loss}`:'BLOCK');
 state.stats.damage+=loss;playSfx(loss?'attack':'guard');
 log(`${label}：${FOES[enemy.id].name}に${loss}ダメージ。`);
 return loss;
}
function recoilEnemy(enemy,damage,knockback=false){
 if(!damage||enemy.hp<=0)return;
 const next=enemy.pos+1;
 const canPush=knockback&&enemy.pos%3<2&&!state.battle.enemies.some(other=>other.hp>0&&other.pos===next);
 if(canPush)enemy.pos=next;
 battleEffect(enemyCell(enemy),canPush?'recoil-back':'recoil');
}
function bugCost(card){
 if(heroStyle()==='bug') card.bugCost=pick([0,1,2,3]);
}

const SYNTHESIS_RECIPES={
 element_blade:['heat_edge','water_sword','lightning_sword','wood_sword'],
 rail_burst:['packet_shot','quick_reload'],
 aegis_counter:['charge_wall','return_wave'],
 storm_cleave:['arc_edge','breach_slash'],
 pulse_cannon:['pulse_round','reserve_mag'],
 capacitor_aegis:['capacitor_wall','guard_echo'],
 thermal_salvo:['thermal_sentry','fire_command']
};
function synthesisMaterials(recipe,hand){
 const indices=new Set();
 for(const id of recipe){
   const index=hand.findIndex((card,i)=>card.id===id&&!indices.has(i));
   if(index<0)return null;
   indices.add(index);
 }
 return [...indices];
}
function heroRecipes(){
 return Object.entries(SYNTHESIS_RECIPES).filter(([id])=>CARD[id].hero===heroId());
}
function synthesisRecipeHint(card){
 return heroRecipes().filter(([,recipe])=>recipe.includes(card.id))
   .map(([,recipe])=>recipe.filter(id=>id!==card.id).map(id=>CARD[id].name).join(' ＋ '))
   .join(' ／ ');
}
function synthesisCandidates(staged){
 if(!staged.length)return [];
 const ids=staged.map(card=>card.id);
 return heroRecipes().filter(([,recipe])=>synthesisMaterials(ids,recipe.map(entry)));
}
function canStageSynthesis(card){
 if(!card||state.battle.phase!=='player')return false;
 return synthesisCandidates([...(state.battle.synthesisSlots||[]),card]).length>0;
}
function synthesisCardFace(card){
 return `<img src="${cardArt(card)}" alt="" draggable="false"><span class="synthesis-cost">${cardCost(card)}</span><span class="synthesis-card-name">${cardName(card)}</span>`;
}
function synthesisTrayHTML(){
 const battle=state.battle;
 const staged=battle.synthesisSlots||[];
 const [candidate]=synthesisCandidates(staged);
 const [recipeId,recipe]=candidate||[];
 const slotCount=Math.max(2,staged.length,recipe?.length||0);
 const missing=recipe?.filter(id=>!staged.some(card=>card.id===id))||[];
 const slots=Array.from({length:slotCount},(_,index)=>{
   const card=staged[index];
   const needed=missing[index-staged.length];
   return card
     ? `<button class="synthesis-mini synthesis-material card-${CARD[card.id].el}" data-action="return-material" data-index="${index}" aria-label="${cardName(card)}を手札に戻す" title="手札に戻す">${synthesisCardFace(card)}<span class="synthesis-remove" aria-hidden="true">×</span></button>`
     : `<span class="synthesis-mini synthesis-empty ${needed?'synthesis-needed':''}" ${index===staged.length?'data-synthesis-drop':''} aria-label="${needed?CARD[needed].name+'が必要':'カード '+String.fromCharCode(65+index)}">${needed?synthesisCardFace(entry(needed)):'<span aria-hidden="true">＋</span>'}<span class="synthesis-drop-label">＋ セット</span></span>`;
 }).join('');
 const ready=recipe?.length===staged.length;
 const known=recipeId&&(state.synthesisDiscovered?.includes(recipeId)||[battle.hand,battle.exhaust].some(pile=>pile.some(card=>card.id===recipeId)));
 return `<h3>合成</h3>
   <div class="synthesis-assembly">
     <div class="synthesis-slots">${slots}</div>
     <span class="synthesis-arrow" aria-hidden="true">›</span>
     <div class="synthesis-result" aria-live="polite">
       ${known?`<div class="synthesis-mini card-${CARD[recipeId].el}" title="${cardText(entry(recipeId))}">${synthesisCardFace(entry(recipeId))}</div>`:`<div class="synthesis-mini synthesis-mystery" aria-label="${recipe?'未発見のカード':'合成結果'}">？</div>`}
     </div>
   </div>
   <button class="btn synthesis-submit" data-action="synthesize" data-recipe="${recipeId||''}" ${ready?'':'disabled'}>合成する</button>
   <details class="synthesis-recipe-list" ${staged.length?'open':''}><summary>必要カード</summary>
     ${(candidate?[candidate]:heroRecipes()).map(([,materials])=>`<div class="synthesis-recipe">${materials.map(id=>{
       const status=staged.some(card=>card.id===id)?'staged':battle.hand.some(card=>card.id===id)?'in-hand':'missing';
       const label={staged:'セット済み', 'in-hand':'手札にあり',missing:'手札になし'}[status];
       return `<span class="${status}" title="${label}" aria-label="${CARD[id].name}、${label}">${CARD[id].name}</span>`;
     }).join('')}</div>`).join('')}
   </details>
   <div class="synthesis-controls">
     <label><input id="synthesisFilter" type="checkbox" ${battle.synthesisFilter?'checked':''}> 合成可能のみ</label>
     <select id="synthesisSort" aria-label="手札の並べ替え">
       <option value="hand">手札順</option>
       <option value="name" ${battle.synthesisSort==='name'?'selected':''}>名前順</option>
       <option value="cost" ${battle.synthesisSort==='cost'?'selected':''}>コスト順</option>
     </select>
   </div>
   <div id="synthesisHand" class="synthesis-hand" aria-label="合成用の手札">${synthesisHandHTML()}</div>`;
}
function synthesisHandHTML(){
 const battle=state.battle;
 let cards=battle.hand.map((card,index)=>({card,index,eligible:canStageSynthesis(card)}));
 if(battle.synthesisFilter)cards=cards.filter(({eligible})=>eligible);
 if(battle.synthesisSort==='name')cards.sort((a,b)=>cardName(a.card).localeCompare(cardName(b.card),'ja'));
 if(battle.synthesisSort==='cost')cards.sort((a,b)=>cardCost(a.card)-cardCost(b.card));
 return cards.map(({card,index,eligible})=>`<button class="synthesis-mini synthesis-hand-card card-${CARD[card.id].el}" data-action="stage-material" data-index="${index}" ${eligible?'':'disabled'}>${synthesisCardFace(card)}</button>`).join('')
   || '<p class="synthesis-empty-list">該当するカードはありません。</p>';
}
document.addEventListener('change',event=>{
 const input=event.target;
 if(state?.screen!=='battle'||!['synthesisFilter','synthesisSort'].includes(input.id))return;
 state.battle[input.id]=input.id==='synthesisFilter'?input.checked:input.value;
 $('synthesisHand').innerHTML=synthesisHandHTML();
 save();
});
function battleHandHTML(battle){
 return battle.hand.length?battle.hand.map(battleCardHTML).join(''):'<p class="muted">手札は空です。</p>';
}
function refreshSynthesis(){
 const tray=$('synthesisTray');
 const hand=$('battleHand');
 tray.innerHTML=synthesisTrayHTML();
 if(hand){
   const scroll=hand.scrollLeft;
   hand.innerHTML=battleHandHTML(state.battle);
   hand.scrollLeft=scroll;
 }
 hoverCard=null;armedMoveIndex=null;
 renderBattleGrid(true);
 save();
}
function stageSynthesisCard(index){
 const battle=state?.battle,card=battle?.hand[index];
 if(state?.screen!=='battle'||!canStageSynthesis(card))return false;
 (battle.synthesisSlots??=[]).push(...battle.hand.splice(index,1));
 playSfx('card-select');
 refreshSynthesis();
 return true;
}
function returnSynthesisCard(index){
 const battle=state?.battle;
 if(state?.screen!=='battle'||battle.phase!=='player'||!battle.synthesisSlots?.[index])return false;
 battle.hand.push(...battle.synthesisSlots.splice(index,1));
 refreshSynthesis();
 return true;
}
function synthesizeCard(id){
 const battle=state?.battle;
 const recipe=Object.hasOwn(SYNTHESIS_RECIPES,id)&&SYNTHESIS_RECIPES[id];
 if(!recipe||state.screen!=='battle'||battle?.phase!=='player'||CARD[id].hero!==heroId())return false;
 const slots=battle.synthesisSlots||[];
 const indices=synthesisMaterials(recipe,slots);
 if(!indices)return false;
 const result=entry(id);
 for(const index of [...indices].sort((a,b)=>b-a))battle.exhaust.push(...slots.splice(index,1));
 bugCost(result);
 battle.hand.push(result);
 const discovered=state.synthesisDiscovered??=[];
 if(!discovered.includes(id))discovered.push(id);
 hoverCard=null;armedMoveIndex=null;
 playSfx('deploy');
 battleEffect(playerCell(),'charge');
 log(`${CARD[id].name}を合成。`);
 render();
 return true;
}
const CARD_OWNER=Object.fromEntries(Object.keys(HEROES).map(hero=>[hero,Object.keys(CARD).filter(id=>CARD[id].hero===hero&&!CARD[id].synthesis)]));
const cardBelongsTo=(id,hero)=>id==='strike'||id==='defend'||CARD_OWNER[hero].includes(id);
const RETIRED_ATTACKS=new Set(['pulse','lance','spark','root','sweep','torrent','thunder','thorn','overload']);
const FOES={
 mote:{behavior:'sweep',name:'グリッチ・モス',icon:'👾',el:'wood',hp:25,dmg:6},
 jelly:{behavior:'dodge',name:'ノイズ・クラゲ',icon:'🪼',el:'water',hp:30,dmg:7},
 sparkbug:{name:'パルスバグ',icon:'⚡',el:'bolt',hp:29,dmg:7},
 ember:{name:'熱暴走ワーム',icon:'🔥',el:'fire',hp:31,dmg:8},
 shard:{behavior:'armor',name:'シェル破片',icon:'🔻',el:'neutral',hp:19,dmg:5},
 sentinel:{name:'検閲センチネル',icon:'🛡️',el:'neutral',hp:52,dmg:11},
 hunter:{name:'トレースハンター',icon:'🕷️',el:'bolt',hp:47,dmg:10},
 warden:{name:'アーカイブ番人',icon:'💠',el:'water',hp:90,dmg:12,boss:true},
 phantom:{name:'残響ファントム',icon:'👁️',el:'fire',hp:105,dmg:14,boss:true},
 origin:{name:'リフト原点',icon:'🌀',el:'wood',hp:125,dmg:16,boss:true}
};
const PIECES={
 memory:{name:'拡張メモリ',shape:[[0,0],[1,0]],effect:'HP上限+5',bonus:'hp',value:5},
 cache:{name:'防護キャッシュ',shape:[[0,0],[0,1],[1,1]],effect:'戦闘開始ガード+5',bonus:'guard',value:5},
 clock:{name:'高速クロック',shape:[[0,0],[1,0],[1,1]],effect:'攻撃+2',bonus:'power',value:2},
 battery:{name:'予備バッテリー',shape:[[0,0],[0,1],[0,2]],effect:'戦闘開始エネルギー+1',bonus:'energy',value:1},
 route:{name:'経路キャッシュ',shape:[[0,0],[1,0],[2,0]],effect:'毎ターン移動+1',bonus:'move',value:1},
 archive:{name:'復元アーカイブ',shape:[[0,0],[1,0],[0,1],[1,1]],effect:'戦闘後HP+3',bonus:'heal',value:3},
 prism:{name:'属性プリズム',shape:[[0,0],[1,0],[1,1],[2,1]],effect:'有利属性の倍率+0.25',bonus:'element',value:.25}
};
const RELICS={
 kernel:{name:'予備カーネル',effect:'最大HP+7、現在HP+7',kind:'hp'},
 packet:{name:'高速パケット',effect:'戦闘開始時に1枚追加で引く',kind:'draw'},
 wire:{name:'強化配線',effect:'各戦闘の最初の攻撃+4',kind:'first'},
 armor:{name:'断片装甲',effect:'各ターン開始時ガード+2',kind:'guard'},
 beacon:{name:'回復ビーコン',effect:'戦闘終了時HP+4',kind:'heal'},
 lens:{name:'透視レンズ',effect:'敵が脆弱なら攻撃+2',kind:'vuln'}
};
const NODE_LABEL={fight:['⚔','通常戦'],elite:['✦','強敵'],rest:['✚','休憩'],shop:['¤','ショップ'],event:['?','イベント'],boss:['☣','ボス']};
const STAGE_NAMES=['途切れた街路','逆流する記録庫','原点プロトコル'];
const SAVE_KEY='patch-rift-run-v2';
let state=null,hoverCard=null,armedMoveIndex=null,boardSelection=null,boardRotation=0;
const MOVE_DIRS={attack:['up','right'],skill:['down','left'],spell:['down','left'],power:[]};
const DIR_ICON={up:'↑',down:'↓',left:'←',right:'→'};
const moveDirections=c=>MOVE_DIRS[cardType(CARD[c.id])];
const pick=a=>a[Math.floor(Math.random()*a.length)];
const shuffled=a=>{a=[...a];for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const entry=id=>({id,up:0});
const cardName=c=>CARD[c.id].name+(c.up?'＋':'');
const cardCost=c=>heroStyle()==='bug'&&Number.isInteger(c.bugCost)?c.bugCost:Math.max(0,CARD[c.id].cost-(c.up&&CARD[c.id].cost>=2?1:0));
const cardNum=(c,key)=>CARD[c.id][key]?CARD[c.id][key]+(c.up?(key==='damage'?3:key==='guard'?3:key==='heal'?3:0):0):0;
const bonus=kind=>state?.boardPlaced.reduce((n,p)=>n+(PIECES[p.id].bonus===kind?PIECES[p.id].value:0),0)||0;
const hasRelic=kind=>state?.relics.some(id=>RELICS[id].kind===kind);
function specialStyle(){if(!state)return null;let touching=(a,b)=>a.cells.some(([ax,ay])=>b.cells.some(([bx,by])=>Math.abs(a.x+ax-b.x-bx)+Math.abs(a.y+ay-b.y-by)===1));let pair=(id1,id2)=>state.boardPlaced.some(a=>a.id===id1&&state.boardPlaced.some(b=>b.id===id2&&touching(a,b)));const onEdge=id=>state.boardPlaced.some(p=>p.id===id&&p.cells.some(([x,y])=>[0,3].includes(p.x+x)||[0,3].includes(p.y+y)));if(pair('clock','battery'))return {name:'バグスタイル',kind:'bug',effect:HERO_STYLES.bug.effect};if(pair('route','prism')&&onEdge('route'))return {name:'シャドースタイル',kind:'shadow',effect:HERO_STYLES.shadow.effect};if(pair('clock','route'))return {name:'オーバードライブ',effect:'攻撃+1、毎ターン移動+1',kind:'speed'};if(pair('memory','cache'))return {name:'フォートレス',effect:'最大HP+3、戦闘開始ガード+3',kind:'fortress'};return null}
const maxHp=()=>state.maxHp+bonus('hp')+(specialStyle()?.kind==='fortress'?3:0);
function save(){if(state&&!state.debugPreset&&state.screen!=='end')localStorage.setItem(SAVE_KEY,JSON.stringify(state))}
const ROUTE_LANES=3;
const ROUTE_EVENTS=['fight','fight','fight','fight','event','event','elite','shop','rest'];
function freshMap(){
 return Array.from({length:7},(_,floor)=>{
   if(floor===0||floor>=5)return Array(ROUTE_LANES).fill(floor===0?'fight':floor===5?'rest':'boss');
   const row=Array.from({length:ROUTE_LANES},()=>pick(ROUTE_EVENTS));
   if(row.every(type=>type===row[0]))row[Math.floor(Math.random()*row.length)]=pick(ROUTE_EVENTS.filter(type=>type!==row[0]));
   return row;
 });
}
function freshEdges(lanes=ROUTE_LANES){
 return Array.from({length:6},(_,floor)=>Array.from({length:lanes},(_,lane)=>{
   if(floor>=4)return [lane];
   const nearby=[lane-1,lane+1].filter(index=>index>=0&&index<lanes);
   return [lane,pick(nearby)].sort((a,b)=>a-b);
 }));
}
function limitSavedRoutes(run){
 for(let floor=Math.max(0,run.floor-1);floor<run.edges.length;floor++){
   const limit=floor>=4?1:2;
   run.edges[floor]=run.edges[floor].map((links,lane)=>{
     if(links.length<=limit)return links;
     return [lane,...links.filter(dest=>dest!==lane)].slice(0,limit).sort((a,b)=>a-b);
   });
 }
}
function newRun(hero='male',debugPreset=null){heroMotion=null;state={hero,debugPreset,cardOwnership:2,formUsage:{}, screen:'map',stage:0,floor:0,lane:1,map:freshMap(),edges:freshEdges(),path:[],hp:72,maxHp:72,gold:75,deck:[...Array.from({length:5},()=>entry('strike')),...Array.from({length:4},()=>entry('defend')),...HEROES[hero].starter.map(entry)],relics:[],pieces:['memory'],boardPlaced:[],style:null,usage:{},roleUsage:{},history:[],currentNode:null,battle:null,reward:null,shop:null,event:null,stats:{fights:0,cards:0,damage:0}};hoverCard=null;armedMoveIndex=null;if(!debugPreset){render();save()}}
function migrateCardOwnership(run){
 if(run.cardOwnership===2)return;
 const hero=HEROES[run.hero]?run.hero:'male';
 run.hero=hero;
 const permitted=id=>cardBelongsTo(id,hero)?id:(CARD[id]?.damage||RETIRED_ATTACKS.has(id))?'strike':'defend';
 const replace=cards=>cards?.forEach(card=>{card.id=permitted(card.id)});
 replace(run.deck);
 for(const pile of ['hand','draw','discard','exhaust'])replace(run.battle?.[pile]);
 for(const selection of [run.reward,run.shop]){
   if(!selection?.cards)continue;
   const replacements=shuffled(CARD_OWNER[hero].filter(id=>!selection.cards.includes(id)));
   selection.cards=selection.cards.map(id=>cardBelongsTo(id,hero)?id:replacements.pop());
 }
 run.cardOwnership=2;
}
function loadRun(){try{let loaded=JSON.parse(localStorage.getItem(SAVE_KEY));if(!loaded||!loaded.deck||!loaded.map)throw Error();migrateCardOwnership(loaded);state=loaded;heroMotion=null;if(state.battle)state.battle.hand.forEach(c=>{if(!Number.isInteger(c.bugCost))bugCost(c)});if(!state.edges)state.edges=freshEdges(state.map[0].length);limitSavedRoutes(state);if(state.floor<5||(state.floor===5&&state.screen==="map"))state.map[5].fill("rest");if(!state.path)state.path=[];battleEffects.clear();if(state.screen==='battle'&&state.battle?.phase==='victory'){battleWon();return}render()}catch{localStorage.removeItem(SAVE_KEY);render()}}
function log(message){let b=state.battle;if(b){b.log.unshift(message);b.log=b.log.slice(0,12)}}
function addGold(n){state.gold=Math.max(0,state.gold+n)}
function heal(n){let before=state.hp;state.hp=Math.min(maxHp(),state.hp+n);if(state.hp>before)playSfx('heal');return state.hp-before}
const CARD_FAMILY={sword:'ソード',gun:'ガン',shield:'シールド',mech:'メック'};
const cardSubtype=id=>CARD_FAMILY[CARD[id].family]||(id==='strike'?'打撃':'防御');
const CARD_TYPE={attack:'アタック',skill:'スキル',spell:'スペル',power:'パワー'};
const cardType=d=>d.spell||d.reload?'spell':d.deploy?'power':d.damage?'attack':'skill';
const cardLabel=id=>{const d=CARD[id];return `${ELEMENT[d.el]} · ${CARD_TYPE[cardType(d)]} · ${cardSubtype(id)}`};
function cardArt(c){
 const d=CARD[c.id];
 return d.art??(c.id==='strike'?'assets/cards/strike-impact.webp':c.id==='defend'?'assets/cards/defend-impact.webp':d.hero?`assets/heroes/card-${c.id}.png`:`assets/cards/${c.id}.webp`);
}
function cardHTML(c,index,action='play',options={}){
 const d=CARD[c.id], type=cardType(d), directions=moveDirections(c);
 const disabled=options.disabled||(action==='play'&&(cardCost(c)>state.battle.energy||state.battle.phase!=='player'));
 const arrows=Object.entries(DIR_ICON).map(([direction,arrow])=>`<span class="move-arrow move-${direction}${directions.includes(direction)?' is-allowed':''}" aria-hidden="true">${arrow}</span>`).join('');
 const art=cardArt(c);
 const tag=options.preview?'div':'button';
 const attrs=options.preview?'':`data-action="${action}" data-index="${index}" ${options.mode?`data-mode="${options.mode}"`:''} ${disabled?'disabled':''} ${options.unavailable?'aria-disabled="true"':''}`;
 return `<${tag} class="card card-${d.el} role-${d.role} type-${type} card-face" ${attrs}><span class="card-compass" aria-label="コスト ${cardCost(c)}、移動方向 ${(directions.map(direction=>DIR_ICON[direction]).join(' ')||'なし')}"><span class="cost">${cardCost(c)}</span>${arrows}</span><h3>${cardName(c)}</h3><span class="card-illustration"><img src="${art}" alt="" draggable="false"><span class="card-element ${d.el}" aria-label="属性：${ELEMENT[d.el]}">${ELEMENT[d.el]}</span><span class="card-subtype" aria-label="タイプ：${cardSubtype(c.id)}">${cardSubtype(c.id)}</span></span><span class="card-type"><span class="card-kind" aria-label="種類：${CARD_TYPE[type]}">${CARD_TYPE[type]}</span></span><p>${cardText(c)}</p></${tag}>`;
}
function battleCardHTML(c,index){
 const partners=synthesisRecipeHint(c);
 const matches=state.battle.synthesisSlots?.length&&canStageSynthesis(c);
 const stage=partners?`<button class="stage-material" data-action="stage-material" data-index="${index}" title="合成相手：${partners}" aria-label="${cardName(c)}を合成欄に置く。合成相手：${partners}" ${canStageSynthesis(c)?'':'disabled'}>＋ 合成素材</button>`:'';
 return `<div class="battle-card ${matches?'synthesis-match':''} ${armedMoveIndex===index?'move-armed':''}"><div class="stage-material-slot">${stage}</div>${cardHTML(c,index,'select-card')}</div>`;
}
function acquisitionCardHTML(id,index,action){
 const card=entry(id),partners=synthesisRecipeHint(card);
 const owned=heroRecipes().some(([,recipe])=>recipe.includes(id)&&recipe.some(material=>material!==id&&state.deck.some(card=>card.id===material)));
 return `<div class="acquisition-card">${cardHTML(card,index,action)}${partners?`<small class="acquisition-recipe"><b>合成素材</b> ＋ ${partners}${owned?'<span class="recipe-owned">相方あり</span>':''}</small>`:''}</div>`;
}
function cardText(c){let d=CARD[c.id];let t=d.text;if(c.up){t=t.replace(/\d+(?=ダメージ)/,String(cardNum(c,'damage'))).replace(/\d+(?=得る)/,String(cardNum(c,'guard'))).replace(/HPを\d+回復/,`HPを${cardNum(c,'heal')}回復`)}return t}
function relicIconHTML(id){return `<span class="relic-art relic-${id}" aria-hidden="true"></span>`}
function updateHeader(){let stats=$('runStats'),tray=$('relicTray');$('debugButton').hidden=!state?.debugPreset;$('mapButton').hidden=!state||state.screen==='map'||state.screen==='end';if(!state){stats.innerHTML='';tray.innerHTML='';return}stats.innerHTML=`${state.debugPreset?'<span class="debug-indicator">デバッグ中</span>':''}<span><em>階層</em> <strong>${state.stage+1}-${Math.min(7,state.floor+1)}</strong></span>${state.screen==='battle'?'':`<span><em>HP</em> <strong>${state.hp}/${maxHp()}</strong></span>`}<span><em>資金</em> <strong>¤${state.gold}</strong></span><span><em>スタイル</em> <strong>${state.style?ELEMENT[state.style.el]+'／'+state.style.role:'未覚醒'}${specialStyle()?' + '+specialStyle().name:''}</strong></span>`;tray.innerHTML=`<button class="relic-tray-label" data-action="show-relics">レリック ${state.relics.length}</button>${state.relics.map(id=>`<button class="relic-slot" data-action="show-relics" title="${RELICS[id].name}：${RELICS[id].effect}" aria-label="${RELICS[id].name}：${RELICS[id].effect}">${relicIconHTML(id)}</button>`).join('')}`}
function enterScreen(name){
 const app=$('app'),className='screen-'+name;
 if(app.className===className){syncBgm();return;}
 app.className=className;
 syncBgm();
 if(app.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   app.getAnimations().forEach(animation=>animation.cancel());
   app.animate([{opacity:.32,filter:'brightness(1.35)'},{opacity:1,filter:'brightness(1)'}],{duration:name==='battle'?480:340,easing:'ease-out'});
 }
}
function render(){updateHeader();if(!state){renderTitle();return}let app=$('app');enterScreen(state.screen);switch(state.screen){case 'map':app.innerHTML=mapHTML();break;case 'battle':app.innerHTML=battleHTML();break;case 'reward':app.innerHTML=rewardHTML();break;case 'rest':app.innerHTML=restHTML();break;case 'shop':app.innerHTML=shopHTML();break;case 'event':app.innerHTML=eventHTML();break;case 'style':app.innerHTML=styleHTML();break;case 'end':app.innerHTML=endHTML();break}if(state.screen==='battle')renderBattleGrid();if(state.screen==='map'){let sc=$('mapScroll');if(sc)sc.scrollTop=Math.max(0,(6-state.floor)*105+70-sc.clientHeight*.65)}save()}
const DEBUG_PRESETS={
 sword:{label:'ソード合成',hero:'male',form:'sword',cards:['heat_edge','water_sword','lightning_sword','wood_sword','edge_relay']},
 gun:{label:'ガン合成',hero:'male',form:'gun',cards:['packet_shot','quick_reload','execution_round','reserve_mag']},
 shield:{label:'シールド合成',hero:'female',form:'shield',cards:['charge_wall','return_wave','capture_guard','charge_vent']},
 mech:{label:'メックコンボ',hero:'female',form:'mech',cards:['relay_turret','heavy_sentry','ward_drone','overclock_drone','fire_command']}
};
function showDebugMenu(){
 const testing=!!state?.debugPreset,battle=testing&&state.screen==='battle';
 const presets=Object.entries(DEBUG_PRESETS).map(([id,preset])=>`<button class="choice ghost" data-action="debug-start" data-preset="${id}"><b>${preset.label}</b><small>${HEROES[preset.hero].name}</small></button>`).join('');
 openModal(`<h2>デバッグ</h2><p class="mini">テスト戦闘は通常のセーブに保存されません。</p><div class="choice-grid debug-presets">${presets}</div>${battle?'<div class="section-actions"><button class="ghost" data-action="debug-hand">テスト手札に戻す</button><button class="ghost" data-action="debug-resources">HP・リソース補充</button></div>':''}${testing?'<div class="section-actions"><button class="ghost" data-action="debug-exit">デバッグ終了</button></div>':''}`);
}
function debugHand(){
 if(!state?.debugPreset||state.screen!=='battle'||state.battle?.phase!=='player')return;
 state.battle.synthesisSlots=[];
 state.battle.hand=DEBUG_PRESETS[state.debugPreset].cards.map(id=>{const card=entry(id);bugCost(card);return card});
 hoverCard=null;armedMoveIndex=null;
 closeModal();render();
}
function debugResources(){
 if(!state?.debugPreset||state.screen!=='battle'||state.battle?.phase!=='player')return;
 const b=state.battle;
 state.hp=maxHp();b.energy=9;b.moves=3;b.guard=12;
 if(heroId()==='male')b.ammo=3;
 else b.charge=12;
 closeModal();render();
}
function startDebugBattle(id){
 if(!Object.hasOwn(DEBUG_PRESETS,id))return;
 const preset=DEBUG_PRESETS[id];
 closeModal();
 newRun(preset.hero,id);
 state.style={el:'neutral',role:'',form:preset.form};
 state.lane=0;state.hp=state.maxHp=100;
 startBattle('fight');
 state.battle.enemies.forEach(enemy=>{enemy.hp=enemy.maxHp=160;enemy.countdown=5;});
 debugHand();
}
function exitDebug(){
 if(!state?.debugPreset)return;
 closeModal();
 state=null;hoverCard=null;armedMoveIndex=null;
 render();
}
function renderTitle(){
 const hasSave=!!localStorage.getItem(SAVE_KEY);
 enterScreen('title');
 $('app').innerHTML=`<section class="launch-title">
   <div class="launch-copy">
     <h1>PATCH<span>//</span>RIFT</h1>
     <p>カードを組み、ネットワークの裂け目を修復せよ。</p>
     <div class="launch-actions">
       <button class="btn launch-primary" data-action="new-run">新しいラン <span aria-hidden="true">→</span></button>
       ${hasSave?'<button class="ghost" data-action="continue">続きから</button>':''}
       <button class="ghost" data-action="open-debug">デバッグ</button>
     </div>
   </div>
 </section>`;
}
function mapHTML(preview=false){
 const s=state,lanes=s.map[0].length;
 const x=lane=>105+390*lane/(lanes-1),y=f=>700-f*105;
 let lines=[];for(let f=0;f<6;f++)for(let lane=0;lane<lanes;lane++)for(let dest of s.edges[f][lane]){let visited=s.path[f]===lane&&s.path[f+1]===dest,upcoming=f===s.floor-1&&s.lane===lane;lines.push(`<line class="route-line ${visited?'visited':''} ${upcoming?'upcoming':''}" x1="${x(lane)}" y1="${y(f)}" x2="${x(dest)}" y2="${y(f+1)}"/>`)}
 let nodes=[];for(let f=6;f>=0;f--)for(let lane=0;lane<lanes;lane++){let type=s.map[f][lane],[icon,label]=NODE_LABEL[type],available=!preview&&f===s.floor&&(f===0||s.edges[f-1]?.[s.lane]?.includes(lane)),past=f<s.floor,chosen=s.path[f]===lane;nodes.push(`<button class="route-node ${type} ${available?'available':''} ${past?'past':''} ${chosen?'chosen':''}" style="left:${x(lane)/6}%;top:${y(f)}px" data-action="node" data-floor="${f}" data-lane="${lane}" aria-label="階層${f+1} ${label}${available?' 進入可能':''}" title="階層${f+1} ${label}" ${available?'':'disabled'}><span class="route-glyph">${icon}</span><span class="route-node-label">${label}</span></button>`)}
 let legend=['event','shop','rest','fight','elite','boss'].map(type=>`<div><span class="legend-glyph ${type}">${NODE_LABEL[type][0]}</span>${NODE_LABEL[type][1]}</div>`).join('');
 return `<div class="map-screen-header"><h1>ステージ ${s.stage+1}：${STAGE_NAMES[s.stage]}</h1></div><div class="route-layout"><aside class="route-left">${preview?'':'<button class="map-back" data-action="to-title" aria-label="タイトルへ戻る">➜</button>'}<p>現在の階層<br><strong>${s.floor+1} / 7</strong></p></aside><div class="route-scroll" id="mapScroll"><div class="route-paper"><svg class="route-lines" viewBox="0 0 600 780" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>${nodes.join('')}</div></div><aside class="route-legend"><h2>凡例</h2>${legend}</aside></div>`
}
function enterNode(f,lane){if(state.screen!=='map'||f!==state.floor||!state.map[f]?.[lane]||(f>0&&!state.edges[f-1]?.[state.lane]?.includes(lane)))return;state.lane=lane;state.path[f]=lane;let type=state.map[f][lane];state.currentNode=type;if(['fight','elite','boss'].includes(type))startBattle(type);else if(type==='rest'){state.screen='rest';render();save()}else if(type==='shop'){state.shop=generateShop();state.screen='shop';render();save()}else{state.event=generateEvent();state.screen='event';render();save()}}
function finishNode(){state.currentNode=null;state.floor++;if(state.floor>=7){state.screen='style';state.floor=7}else state.screen='map';render();save()}
function enemyGroup(type){let stage=state.stage;if(type==='boss')return [{id:['warden','phantom','origin'][stage],pos:4}];let common=stage===0?['mote','jelly','sparkbug','shard']:stage===1?['jelly','ember','sparkbug','shard']:['ember','sparkbug','mote','shard'];if(type==='elite')return [{id:pick(stage===0?['sentinel','hunter']:['hunter','sentinel']),pos:4}];let first=stage===0&&state.floor===0?(['mote','jelly','shard','sparkbug'][state.lane]??pick(common)):pick(common);if(state.floor>=2&&Math.random()<.5)return [{id:first,pos:3},{id:pick(common),pos:5}];return [{id:first,pos:4}]}
function intentFor(enemy){
 const b=state.battle;
 const row=Math.floor(b.pos/3),column=b.pos%3;
 const patterns={
   mote:['row','spot'],jelly:['column','cross'],shard:['guard','row','diagonal'],
   sparkbug:['cross','column','spot'],ember:['corners','row','spot'],
   sentinel:['guard','cross','column'],hunter:['diagonal','spot','row'],
   warden:['row','cross','corners'],phantom:['diagonal','column','cross'],origin:['cross','corners','diagonal']
 };
 const sequence=patterns[enemy.id]||['row','column'];
 const step=enemy.intentStep??sequence.indexOf(enemy.intent?.mode);
 enemy.intentStep=(step+1)%sequence.length;
 const mode=sequence[enemy.intentStep];
 const index=mode==='row'?row:mode==='column'?column:mode==='diagonal'?pick([0,1]):ownCells[b.pos];
 return {mode,index};
}
function startBattle(type){heroMotion=null;battleEffects.clear();preloadHeroPoses(heroId());let opponents=enemyGroup(type).map((foe,i)=>({uid:i+1,id:foe.id,pos:foe.pos,hp:FOES[foe.id].hp+state.stage*6+(type==='boss'?0:Math.max(0,state.floor-2)*2),maxHp:FOES[foe.id].hp+state.stage*6+(type==='boss'?0:Math.max(0,state.floor-2)*2),guard:0,weak:0,vulnerable:0,intent:null,countdown:type==='elite'?2:3}));state.battle={type,phase:'player',turn:1,pos:5,energy:3+bonus('energy'),moves:bonus('move')+(state.style?.role==='機動'?1:0)+(specialStyle()?.kind==='speed'?1:0),ammo:0,charge:0,devices:[],guard:bonus('guard')+(hasRelic('guard')?2:0)+(specialStyle()?.kind==='fortress'?3:0),power:0,firstAttack:true,hand:[],draw:shuffled(state.deck.map(c=>({...c}))),discard:[],exhaust:[],enemies:opponents,log:[],supportUsed:false};opponents.forEach(e=>e.intent=intentFor(e));drawCards(5+(hasRelic('draw')?1:0));state.screen='battle';hoverCard=null;armedMoveIndex=null;log(`${opponents.map(e=>FOES[e.id].name).join(' と ')}が現れた。`);render()}
function drawCards(n){let b=state.battle,before=b.hand.length;for(let i=0;i<n;i++){if(b.hand.length+(b.synthesisSlots?.length||0)>=10)break;if(!b.draw.length){b.draw=shuffled(b.discard.splice(0));if(!b.draw.length)break}const card=b.draw.pop();bugCost(card);b.hand.push(card)}if(b.hand.length>before)playSfx('card-draw')}
function enemyCell(e){return Math.floor(e.pos/3)*6+3+e.pos%3}
function playerCell(){return Math.floor(state.battle.pos/3)*6+state.battle.pos%3}
function attackCells(card){if(!card||!CARD[card.id].pattern)return new Set();let pattern=CARD[card.id].pattern,b=state.battle,x=b.pos%3,y=Math.floor(b.pos/3),out=new Set();const add=(cx,cy)=>{if(cx>=0&&cx<6&&cy>=0&&cy<3)out.add(cy*6+cx)};if(pattern==='enemyfield'){for(let row=0;row<3;row++)for(let col=3;col<6;col++)add(col,row)}else if(pattern==='square2'){let top=Math.min(y,1);for(let dy=0;dy<2;dy++)for(let dx=1;dx<=2;dx++)add(x+dx,top+dy)}else if(pattern==='cross'){for(let dx=1;dx<=3;dx++)add(x+dx,y);add(x+2,y-1);add(x+2,y+1)}else if(pattern==='wide'){for(let dx=1;dx<=3;dx++)for(let row=0;row<3;row++)add(x+dx,row)}else{let length=pattern==='line5'?5:pattern==='line4'?4:3;for(let dx=1;dx<=length;dx++)add(x+dx,y)}return out}
function attackModifiers(card){
 const b=state.battle, d=CARD[card.id],form=heroStyle();
 return {
   loaded:d.family==='gun'&&b.ammo>0?(form==='gun'?4:2):0,
   charge:d.counter?(b.charge||0):0,
   styleDamage:d.family==='sword'?((form==='sword'?2:0)+(b.swordBoost||0)):0,
   follow:d.family==='sword'&&form==='sword'&&cardCost(card)<=1?3:0
 };
}
function attackForecast(card,enemy,modifiers=attackModifiers(card)){
 const b=state.battle,d=CARD[card.id],foe=FOES[enemy.id];
 const multiplier=ADV[d.el]===foe.el?1.5+bonus('element'):ADV[foe.el]===d.el?.75:1;
 const base=cardNum(card,'damage')+modifiers.loaded+modifiers.charge+modifiers.styleDamage+(enemy.vulnerable?(d.exposedBonus||0):0)+b.power+bonus('power')
   +(specialStyle()?.kind==='speed'?1:0)+(b.firstAttack&&hasRelic('first')?4:0)
   +(enemy.vulnerable&&hasRelic('vuln')?2:0)+(state.style?.role==='攻撃'&&state.style.el===d.el?2:0);
 const amount=Math.ceil(base*multiplier*(enemy.vulnerable?1.25:1));
 const main=Math.max(0,amount-enemy.guard);
 const follow=enemy.hp>main?modifiers.follow:0;
 const hp=main+Math.max(0,follow-Math.max(0,enemy.guard-amount));
 return {amount,follow,hp};
}
const battleEffects=new Map();
function battleEffect(cell,kind,label=''){
 const effects=battleEffects.get(cell)||[];
 effects.push({kind,label});battleEffects.set(cell,effects);
}
function enemyDamage(enemy,extraWeak=0){return Math.max(1,FOES[enemy.id].dmg+state.stage*2-((enemy.weak||extraWeak)?3:0))}
function intentHits(intent,cell){
 if(!ownCells.includes(cell)||!intent)return false;
 const row=Math.floor(cell/6),column=cell%6;
 switch(intent.mode){
   case 'row':return row===intent.index;
   case 'column':return column===intent.index;
   case 'spot':return cell===intent.index;
   case 'cross':return row===Math.floor(intent.index/6)||column===intent.index%6;
   case 'corners':return row!==1&&column!==1;
   case 'diagonal':return intent.index===0?row===column:row+column===2;
   default:return false;
 }
}
function dangerAt(cell){
 return ownCells.includes(cell)&&state.battle.enemies.some(e=>e.hp>0&&intentHits(e.intent,cell));
}
function cardGuardGain(card){
 const d=CARD[card.id], b=state.battle;
 if(!d.guard)return 0;
 return cardNum(card,'guard')+(d.chargeToGuard?(b.charge||0):0)
   +(d.family==='shield'&&heroStyle()==='shield'?2:0)
   +(state.style?.role==='防御'&&state.style.el===d.el?2:0);
}
function counterPreview(enemies,cell,guard,extraWeak=()=>0){
 if(!enemies.length)return '';
 if(cell===null)return '反撃あり・移動先はランダム';
 const hits=enemies.filter(enemy=>intentHits(enemy.intent,cell));
 if(!hits.length)return '反撃を回避';
 const damage=hits.reduce((sum,enemy)=>sum+enemyDamage(enemy,extraWeak(enemy)),0);
 return damage>guard?`被ダメージ予測 ${damage-guard}`:'ガードで防ぐ';
}
function enemyBadge(enemy){
 const count=enemy.countdown??3;
 const guard=enemy.intent.mode==='guard';
 const amount=guard?'ガード8':`${enemyDamage(enemy)}ダメージ`;
 const pattern={row:'横一列',column:'縦一列',spot:'狙撃',cross:'十字',corners:'四隅',diagonal:'斜め',guard:'防御'}[enemy.intent.mode];
 const title=`${FOES[enemy.id].name}・あと${count}回：${pattern}・${amount}`;
 return `<span class="enemy-intent ${count<=1?'intent-ready':''}" title="${title}" aria-label="${title}"><b><small>あと</small> ${count}</b><span class="enemy-pattern">${pattern} <strong>${guard?'◇':'⚡'}${guard?8:enemyDamage(enemy)}</strong></span>${enemy.guard?`<span class="enemy-guard">▰ ${enemy.guard}</span>`:''}${enemy.vulnerable?`<span class="enemy-vulnerable" title="脆弱 ${enemy.vulnerable}">◈${enemy.vulnerable}</span>`:''}${enemy.weak?`<span class="enemy-weakened" title="弱体 ${enemy.weak}">↓${enemy.weak}</span>`:''}</span>`;
}
function heroResource(){
 const b=state.battle,male=heroId()==='male',ammo=b.ammo||0;
 const rounds=male&&ammo>0?`<span class="hero-ammo" aria-label="装填済み ${ammo} / 3">${Array.from({length:ammo},()=>'<img src="assets/heroes/ammo-cartridge.webp" alt="">').join('')}</span>`:'';
 const charge=!male?`<span class="hero-chip hero-charge" aria-label="シールドチャージ ${b.charge||0}">◇ <b>${b.charge||0}</b></span>`:'';
 const sword=b.swordBoost?`<span class="hero-chip hero-combo" title="次のソード攻撃 +${b.swordBoost}">⚔ +${b.swordBoost}</span>`:'';
 const spare=b.spareShot?'<span class="hero-chip hero-combo" title="次の装填射撃は弾を消費しない">∞</span>':'';
 const turret=b.deviceBoost?`<span class="hero-chip hero-combo" title="次の砲台射撃 +${b.deviceBoost}">◎ +${b.deviceBoost}</span>`:'';
 return `<span class="hero-resource"><span class="hero-chip hero-guard" aria-label="ガード ${b.guard||0}">ガード <b>${b.guard||0}</b></span>${rounds}${charge}${sword}${spare}${turret}</span>`;
}
function combatHp(hp,max,side){
 const value=Math.max(0,hp), fill=Math.min(100,value/max*100);
 return `<span class="combat-hp combat-hp-${side}" aria-label="HP ${value} / ${max}"><span class="combat-hp-fill" style="width:${fill}%"></span><span class="combat-hp-value">${value}/${max}</span></span>`;
}
function battleHTML(){
 let b=state.battle;
 return `<div class="battle-layout"><section class="battlefield" aria-label="戦闘盤">
 <div class="battle-top-hud"><div class="battle-vitals"><span class="battle-turn">ターン ${b.turn}</span><span title="${HERO_STYLES[heroStyle()].effect||''}">${HERO_STYLES[heroStyle()].name}</span></div><div class="battle-hud-buttons"><button data-action="toggle-battle-log" aria-label="行動ログを表示">▤<small>ログ</small></button><button data-action="battle-board" aria-label="コアボードを表示">◇<small>コア</small></button><button data-action="battle-help" aria-label="遊び方を表示">☰<small>操作</small></button></div></div>
 <div class="arena-atmosphere" aria-hidden="true"></div><div class="arena-pulse" aria-hidden="true"></div><div id="battleGrid" class="battle-grid"></div>
 <aside id="battleLog" class="battle-log-popover" hidden><h2>行動ログ</h2><div class="log">${b.log.map(x=>`<div>${x}</div>`).join('')}</div></aside></section>
 <div class="battle-bottom-hud"><div class="battle-hand-stack"><div class="battle-resources"><div class="energy-diamond"><span aria-hidden="true">◆</span><span class="mana-label">残りマナ</span><strong>${b.energy}</strong><span id="manaPreview" class="mana-preview"></span></div><div class="bonus-move">追加移動 <b>${b.moves}</b></div></div><p id="cardActionNotice" class="card-action-notice"></p><section id="battleHand" class="hand" aria-label="手札">${battleHandHTML(b)}</section></div><section id="synthesisTray" class="synthesis-tray" aria-label="合成欄">${synthesisTrayHTML()}</section><div class="battle-turn-controls"><button class="end-turn-button" data-action="end-turn">ターン終了 <span>→</span></button><div class="battle-piles"><button data-action="battle-draw" aria-label="山札 ${b.draw.length}枚">▣ <b>${b.draw.length}</b><small>山札</small></button><button data-action="battle-discard" aria-label="捨て札 ${b.discard.length}枚">▤ <b>${b.discard.length}</b><small>捨て札</small></button></div></div></div></div>`
}
function showBattlePile(kind){let b=state?.battle;if(!b)return;let pile=kind==='draw'?b.draw:b.discard,title=kind==='draw'?'山札':'捨て札';openModal(`<h2>${title} <span class="mini">${pile.length}枚</span></h2><div class="deck-list">${pile.map(c=>`<div class="deck-item"><span class="tag ${CARD[c.id].el}">${cardLabel(c.id)}</span><b style="display:block;margin:5px 0">${cardName(c)}</b><small>${cardText(c)}</small></div>`).join('')||'<p class="muted">カードはありません。</p>'}</div>`)}
function validMove(i,card){if(heroStyle()==='shadow')return !card&&ownCells.includes(i)&&i!==playerCell()&&!deviceAt(i);if(deviceAt(i))return false;let x=i%6,y=Math.floor(i/6),px=state.battle.pos%3,py=Math.floor(state.battle.pos/3);if(x>=3||Math.abs(x-px)+Math.abs(y-py)!==1)return false;if(!card)return true;let direction=x>px?'right':x<px?'left':y>py?'down':'up';return moveDirections(card).includes(direction)}
function renderBattleGrid(previewOnly=false){
 const grid=$('battleGrid');
 if(!grid)return;
 const b=state.battle,card=b.phase==='player'?b.hand[armedMoveIndex??hoverCard]:null,allowed=card&&cardAllowed(card);
 const d=allowed&&CARD[card.id],playable=d&&cardCost(card)<=b.energy;
 const target=playable?attackCells(card):new Set(), heroCell=playerCell();
 const live=b.enemies.filter(enemy=>enemy.hp>0);
 const imminent=live.filter(enemy=>(enemy.countdown??3)<=1&&enemy.intent?.mode!=='guard');
 const hits=new Map(playable&&d.damage
   ? live.filter(enemy=>target.has(enemyCell(enemy))).map(enemy=>[enemy,attackForecast(card,enemy)])
   : []);
 const survivingCounters=imminent.filter(enemy=>(hits.get(enemy)?.hp||0)<enemy.hp);
 const effectCounter=playable&&(d.fireCommand&&imminent.length&&(b.devices||[]).some(device=>device.kind!=='ward')
   ? '砲撃後に反撃の可能性'
   : counterPreview(survivingCounters,heroCell,b.guard+cardGuardGain(card),enemy=>hits.has(enemy)?d.weak||0:0));
 const mana=$('manaPreview');
 if(mana)mana.textContent=!d?'':playable?` → ${b.energy-cardCost(card)+(d.energy||0)}（効果使用）`:` ／ 効果に必要 ${cardCost(card)}`;
 const notice=$('cardActionNotice');
 if(notice)notice.textContent=card&&imminent.length
   ? playable&&!survivingCounters.length?'効果使用で反撃を阻止できます。':'効果使用・移動の直後に反撃。合成セットはカウントを消費しません。'
   : '';
 const synthesisReady=!!card&&canStageSynthesis(card);
 $('synthesisTray')?.classList?.toggle('can-set-material',synthesisReady);
 const forecastTile=cell=>{
   const x=cell%6,y=Math.floor(cell/6),own=x<3,player=cell===heroCell;
   const enemy=b.enemies.find(unit=>unit.hp>0&&enemyCell(unit)===cell);
   const attack=!own&&target.has(cell);
   const deploy=playable&&d.deploy&&own&&!player&&!deviceAt(cell);
   const movement=own&&!deploy&&(card?allowed&&validMove(cell,card):(b.moves>0||heroStyle()==='shadow')&&validMove(cell,null));
   const skill=deploy||playable&&!d.pattern&&!d.deploy&&player;
   const forecast=attack&&enemy?hits.get(enemy):null;
   const arrow=cell%6>heroCell%6?'→':cell%6<heroCell%6?'←':cell>heroCell?'↓':'↑';
   const randomMove=card&&heroStyle()==='bug';
   const action=attack?`⚔ 攻撃${forecast?` ${forecast.hp}`:''}`:movement?`${randomMove?'?':arrow} 移動`:skill?deploy?'＋ 設置':'使用':'';
   const feedback=movement&&card?counterPreview(imminent,randomMove?null:cell,b.guard):attack||skill?effectCounter:'';
   const label=`${own?'自':'敵'} ${y+1}-${own?x+1:x-2}${player?`、味方 HP ${state.hp}/${maxHp()}`:enemy?`、${FOES[enemy.id].name} HP ${enemy.hp}/${enemy.maxHp}`:''}${action?'、'+action:''}${feedback?'、'+feedback:''}`;
   const markup=action?`<span class="tile-action ${movement?'tile-action-move':attack?'tile-action-attack':'tile-action-skill'} ${forecast?.hp>=enemy?.hp?'lethal-preview':''}" aria-hidden="true"><b>${action}</b>${feedback?`<small>${feedback}</small>`:''}</span>`:'';
   return {own,player,enemy,attack,movement,skill,label,markup};
 };
 if(previewOnly&&grid.querySelectorAll){
   const tiles=grid.querySelectorAll('[data-cell]');
   if(tiles.length===18){
     for(const tile of tiles){
       const p=forecastTile(Number(tile.dataset.cell));
       for(const [name,value] of [['target',p.attack],['hit-target',p.attack&&p.enemy],['move-target',p.movement],['skill-target',p.skill]])tile.classList.toggle(name,!!value);
       tile.setAttribute('aria-label',p.label);
       tile.querySelector('.tile-preview').innerHTML=p.markup;
     }
     return;
   }
 }
 grid.innerHTML=Array.from({length:18},(_,cell)=>{
   const {own,player,enemy:e,attack,movement,skill,label,markup}=forecastTile(cell);
   const danger=own&&dangerAt(cell);
   const urgent=danger&&b.enemies.some(enemy=>enemy.hp>0&&(enemy.countdown??3)<=1&&intentHits(enemy.intent,cell));
   const fx=(battleEffects.get(cell)||[]).map(({kind,label})=>`<span class="battle-fx fx-${kind}" aria-hidden="true">${label}</span>`).join('');
   const recoil=(battleEffects.get(cell)||[]).find(effect=>effect.kind.startsWith('recoil'))?.kind||'';
   const unit=player?heroToken()+heroResource()+combatHp(state.hp,maxHp(),'ally'):e?`<img class="enemy-character ${FOES[e.id].boss?'enemy-boss':''} ${recoil}" src="assets/enemies/${e.id}.webp" alt="">`+enemyBadge(e)+combatHp(e.hp,e.maxHp,'enemy'):deviceAt(cell)?'<img class="hero-device" src="assets/heroes/sentry.png" alt="セントリー">':'';
   const warning=danger?'<span class="enemy-danger-overlay" aria-hidden="true"></span>':'';
   return `<button class="tile ${own?'':'enemy-side'} ${danger?'danger':''} ${urgent?'danger-ready':''} ${attack?'target':''} ${attack&&e?'hit-target':''} ${movement?'move-target':''} ${skill?'skill-target':''} ${player?'player-tile':''}" data-action="tile" data-cell="${cell}" aria-label="${label}">${warning}${unit}<span class="tile-preview">${markup}</span>${fx}</button>`;
 }).join('');
 const overlay=grid.parentElement?.querySelector('.arena-pulse');
 if(battleEffects.size){
   const effects=[...battleEffects.values()].flat();
   if(overlay)overlay.dataset.pulse=effects.some(fx=>fx.kind==='burst')?'enemy':effects.some(fx=>fx.kind.startsWith('trace')||fx.kind==='shot')?'attack':'support';
   if(effects.some(fx=>['shot','slash','impact','follow','damage'].includes(fx.kind))){
     grid.classList?.add('impact-camera');
     const animations=grid.querySelectorAll?.('.hero-pose,.hero-pose-secondary')||[];
     if(typeof matchMedia==='function'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
       for(const pose of animations)for(const animation of pose.getAnimations?.()||[]){
         if(animation.playState!=='running')continue;
         animation.pause();
         setTimeout(()=>{if(pose.isConnected&&animation.playState==='paused')animation.play()},65);
       }
     }
   }
 }
 battleEffects.clear();
 heroMotion=null;
}
function updateCardPreview(){
 for(const wrapper of document.querySelectorAll('.hand .battle-card:not(.drag-ghost)')){
   wrapper.classList.toggle('move-armed',Number(wrapper.querySelector('.card').dataset.index)===armedMoveIndex);
 }
 renderBattleGrid(true);
}
function dropCard(index,i){let b=state.battle,c=b?.hand[index];if(!c||b.phase!=='player'||!cardAllowed(c))return false;const d=CARD[c.id];if(d.deploy&&ownCells.includes(i)&&i!==playerCell()&&!deviceAt(i)&&cardCost(c)<=b.energy){useCard(index,i);return true}if(i%6<3&&validMove(i,c)){armedMoveIndex=index;movePlayer(i);return true}if((CARD[c.id].pattern&&i%6>=3&&attackCells(c).has(i))||(!d.pattern&&!d.deploy&&i===playerCell())){if(cardCost(c)>b.energy){log('エネルギーが足りません。移動には使用できます。');render();return false}useCard(index);return true}return false}
function movePlayer(i){let b=state.battle;if(!b||b.phase!=='player')return;const from=playerCell();const form=heroStyle();if(form==='shadow'&&armedMoveIndex===null&&validMove(i,null)){b.pos=ownCells.indexOf(i);animateHero('move',from);playSfx('move');render();return}const destination=()=>ownCells.indexOf(form==='bug'?pick(ownCells.filter(cell=>cell!==from&&!deviceAt(cell))):i);if(armedMoveIndex!==null){let c=b.hand[armedMoveIndex];if(!c||!cardAllowed(c)||!validMove(i,c)){log('このカードの矢印方向にある隣接マスを選んでください。');render();return}b.pos=destination();animateHero('move',from);playSfx('move');b.hand.splice(armedMoveIndex,1);(CARD[c.id].synthesis?b.exhaust:b.discard).push(c);if(form==='bug')b.hand.forEach(bugCost);state.usage[CARD[c.id].el]=(state.usage[CARD[c.id].el]||0)+1;state.roleUsage['機動']=(state.roleUsage['機動']||0)+1;state.stats.cards++;log(`${cardName(c)}を移動に使用。`);armedMoveIndex=null;hoverCard=null;if(!advanceThreat(false))return;render();return}if(b.moves<1||!validMove(i,null)){log('移動カードを選択してください。追加移動があれば隣接マスを押せます。');render();return}b.pos=destination();animateHero('move',from);playSfx('move');b.moves--;log('追加移動を使用。');render()}
function useCard(index,tile=null){let b=state.battle,c=b.hand[index];if(!c||b.phase!=='player'||!cardAllowed(c)||cardCost(c)>b.energy)return;let d=CARD[c.id];if(d.deploy&&(!ownCells.includes(tile)||tile===playerCell()||deviceAt(tile)))return;const form=heroStyle(),family=d.family,modifiers=attackModifiers(c);if(d.damage&&modifiers.loaded){if(b.spareShot)b.spareShot=false;else b.ammo--;}if(d.counter)b.charge=0;if(d.reload){const rounds=3-(b.ammo||0);b.ammo=3;battleEffect(playerCell(),'reload',rounds>0?'+'+rounds:'');}if(d.deploy){(b.devices??=[]).push({cell:tile,kind:d.deploy});battleEffect(tile,'arrival');playSfx('deploy')}if(d.spareShot)b.spareShot=true;if(d.swordBoost){b.swordBoost=(b.swordBoost||0)+d.swordBoost;battleEffect(playerCell(),'charge','+'+d.swordBoost);}const gainedCharge=d.charge||(d.guardToCharge?Math.min(6,Math.floor(b.guard/2)):0);const guardGain=cardGuardGain(c);if(d.chargeToGuard)b.charge=0;if(gainedCharge){const charge=gainedCharge*(form==='shield'?2:1);b.charge=(b.charge||0)+charge;battleEffect(playerCell(),'charge',`+${charge}`);}if(d.deviceBoost)b.deviceBoost=(b.deviceBoost||0)+d.deviceBoost+(form==='mech'?1:0);if(family)(state.formUsage??={})[family]=(state.formUsage[family]||0)+1;animateHero(d.reload&&!d.damage?'reload':d.swordBoost?'charge':family||(d.guard?'brace':d.damage?'impact':'mech'));b.energy-=cardCost(c);b.hand.splice(index,1);(d.exhaust||d.synthesis?b.exhaust:b.discard).push(c);hoverCard=null;armedMoveIndex=null;state.usage[d.el]=(state.usage[d.el]||0)+1;state.roleUsage[d.role]=(state.roleUsage[d.role]||0)+1;state.stats.cards++;
 if(d.damage){
   const cells=attackCells(c);
   for(const cell of cells)if(!ownCells.includes(cell))battleEffect(cell,family==='gun'?'trace-shot':'trace-cut');
   const targets=b.enemies.filter(e=>e.hp>0&&cells.has(enemyCell(e))).sort((a,b)=>b.pos-a.pos);
   if(!targets.length)log(`${cardName(c)}は空振り。射程を確認しよう。`);
   for(const enemy of targets){
     const result=attackForecast(c,enemy,modifiers);
     let damage=hitEnemy(enemy,result.amount,cardName(c),family==='gun'?'shot':family==='sword'?'slash':'impact');
     if(d.weak)enemy.weak+=d.weak;
     if(result.follow&&enemy.hp>0)damage+=hitEnemy(enemy,result.follow,'連撃','follow');
     if(d.expose&&enemy.hp>0){enemy.vulnerable+=d.expose;battleEffect(enemyCell(enemy),'expose');log('脆弱+'+d.expose+'。');}
     recoilEnemy(enemy,damage,d.knockback);
   }
   b.power=0;b.firstAttack=false;if(family==='sword')b.swordBoost=0;
 }
 if(d.guard){const n=guardGain;b.guard+=n;battleEffect(playerCell(),'guard',`◇ +${n}`);playSfx('guard');log(`ガード+${n}。`)}if(d.heal){let n=heal(cardNum(c,'heal'));log(`HPを${n}回復。`)}if(d.moves){b.moves+=d.moves;log(`追加移動+${d.moves}。`)}if(d.energy){b.energy+=d.energy;log(`エネルギー+${d.energy}。`)}if(d.boost){b.power+=d.boost;log(`次の攻撃+${d.boost}。`)}if(d.fireCommand&&(b.devices||[]).some(device=>device.kind!=='ward'))droneVolley(false);if(d.draw)drawCards(d.draw);if(form==='bug')b.hand.forEach(bugCost);if(d.role==='支援'&&!b.supportUsed){b.supportUsed=true;if(state.style?.role==='支援')heal(2)}if(b.enemies.every(e=>e.hp<=0)){battleWon();return}if(!advanceThreat(false))return;render()}
function enemyStrike(e){
 const b=state.battle,foe=FOES[e.id],intent=e.intent;
 if(intent.mode==='guard'){
   e.guard=Math.max(e.guard,8);
   battleEffect(enemyCell(e),'guard','◇ 8');
   playSfx('guard');
   log(`${foe.name}がガードを展開。`);
 }else{
   for(const cell of ownCells.filter(cell=>intentHits(intent,cell)))battleEffect(cell,'burst');
   if(intentHits(intent,playerCell())){
     const raw=enemyDamage(e),loss=Math.max(0,raw-b.guard);
     b.guard=Math.max(0,b.guard-raw);
     state.hp-=loss;
     playSfx(loss?'hurt':'guard');
     battleEffect(playerCell(),loss?'damage':'guard',loss?`−${loss}`:'BLOCK');
     if(heroStyle()==='shield')b.charge=(b.charge||0)+raw-loss;
     if(loss||!heroMotion)animateHero(loss?'hurt':'brace');
     log(`${foe.name}の反撃：${loss}ダメージ。`);
   }else{
     battleEffect(playerCell(),'evade','DODGE');
     log(`${foe.name}の反撃を回避！`);
   }
 }
 e.weak=Math.max(0,e.weak-1);e.vulnerable=Math.max(0,e.vulnerable-1);
 if(state.hp<=0){state.hp=0;endRun(false);return false}
 // Keep the hit pose on its tile when a counter triggers during the same action.
 const recoiling=battleEffects.get(enemyCell(e))?.some(effect=>effect.kind.startsWith('recoil'));
 if(intent.mode!=='guard'&&!recoiling){
   const free=Array.from({length:9},(_,pos)=>pos).filter(pos=>pos!==e.pos&&!b.enemies.some(other=>other!==e&&other.hp>0&&other.pos===pos));
   if(foe.behavior==='dodge'){
     const sidesteps=free.filter(pos=>pos%3===e.pos%3&&Math.abs(pos-e.pos)===3);
     if(sidesteps.length){battleEffect(enemyCell(e),'fade');e.pos=pick(sidesteps);battleEffect(enemyCell(e),'arrival');}
   }else if(!foe.behavior&&Math.random()<.45&&free.length)e.pos=pick(free);
 }
 e.intent=intentFor(e);e.countdown=b.type==='elite'?2:3;
 return true;
}
function advanceThreat(force){let b=state.battle;for(let e of b.enemies){if(e.hp<=0)continue;if(!force)e.countdown=(e.countdown??3)-1;if(force||e.countdown<=0){if(!enemyStrike(e))return false}}return true}
function endTurn(){let b=state.battle;if(!b||b.phase!=='player')return;b.phase='enemy';playSfx('turn-end');armedMoveIndex=null;hoverCard=null;droneVolley();if(b.enemies.every(e=>e.hp<=0)){battleWon();return}if(!advanceThreat(true))return;for(const card of b.hand)(CARD[card.id].synthesis?b.exhaust:b.discard).push(card);b.discard.push(...(b.synthesisSlots||[]));b.synthesisSlots=[];b.hand=[];b.turn++;b.energy=3;b.moves=bonus('move')+(state.style?.role==='機動'?1:0)+(specialStyle()?.kind==='speed'?1:0);b.guard=(hasRelic('guard')?2:0)+(b.wardGuard||0);b.wardGuard=0;b.power=0;b.supportUsed=false;drawCards(5);b.phase='player';render()}
function randomCards(n){
 const pool=shuffled(CARD_OWNER[heroId()]);
 if(n<2)return pool.slice(0,n);
 const first=pool[0], second=pool.find(id=>CARD[id].family!==CARD[first].family);
 return shuffled([first,second,...pool.filter(id=>id!==first&&id!==second).slice(0,n-2)]);
}
function randomPiece(){let available=Object.keys(PIECES).filter(id=>!state.pieces.includes(id));return available.length?pick(available):null}
function randomRelic(){let available=Object.keys(RELICS).filter(id=>!state.relics.includes(id));return available.length?pick(available):null}
function addRelic(id){if(!id||state.relics.includes(id))return;state.relics.push(id);if(RELICS[id].kind==='hp'){state.maxHp+=7;state.hp+=7}}
function battleWon(){
 const battle=state.battle;
 if(battle.phase!=='victory'&&battleEffects.size&&typeof matchMedia==='function'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   battle.phase='victory';
   render();
   setTimeout(()=>{if(state?.battle===battle&&state.screen==='battle')battleWon()},330);
   return;
 }
 playSfx('victory');let b=state.battle,type=b.type;state.stats.fights++;let gold=type==='boss'?95:type==='elite'?55:30+Math.floor(Math.random()*16);addGold(gold);heal((hasRelic('heal')?4:0)+bonus('heal'));let piece=type==='boss'||type==='elite'||Math.random()<.55?randomPiece():null;let relic=type==='elite'?randomRelic():null;if(relic)addRelic(relic);let relicChoices=type==='boss'?shuffled(Object.keys(RELICS).filter(id=>!state.relics.includes(id))).slice(0,3):[];state.reward={gold,cards:randomCards(3),piece,relic,relicChoices,type};state.history.push({stage:state.stage,floor:state.floor,type,result:'win'});state.battle=null;state.screen='reward';render();save()}
function rewardHTML(){let r=state.reward,needsRelic=r.type==='boss'&&r.relicChoices.length&&!r.relic;return `<h1 class="page-title">戦闘クリア</h1><div class="panel reward-panel"><div class="reward-ledger"><b class="toast">¤ ${r.gold} 獲得</b>${r.piece?`<span>🧩 ${PIECES[r.piece].name} を発見</span>`:''}${r.relic?`<button class="relic-reward" data-action="show-relics">${relicIconHTML(r.relic)}<span><b>${RELICS[r.relic].name}</b><small>${RELICS[r.relic].effect}</small></span></button>`:''}</div>${needsRelic?`<h2>ボスレリックを選択</h2><div class="relic-choice-row">${r.relicChoices.map(id=>`<button class="relic-choice" data-action="choose-relic" data-relic="${id}">${relicIconHTML(id)}<b>${RELICS[id].name}</b><small>${RELICS[id].effect}</small></button>`).join('')}</div>`:''}${needsRelic?'':`<details class="reward-picker"><summary>カード報酬を選ぶ</summary><div class="reward-grid">${r.cards.map((id,i)=>acquisitionCardHTML(id,i,'reward-card')).join('')}</div></details><div class="section-actions"><button class="ghost" data-action="reward-skip">スキップ →</button></div>`}</div>`}
function chooseRelic(id){let r=state.reward;if(!r||r.type!=='boss'||r.relic||!r.relicChoices.includes(id))return;addRelic(id);r.relic=id;r.relicChoices=[];render()}
function resolveReward(index){let r=state.reward;if(r.type==='boss'&&r.relicChoices.length&&!r.relic)return;if(index!==null){state.deck.push(entry(r.cards[index]));playSfx('reward')}if(r.piece&&!state.pieces.includes(r.piece))state.pieces.push(r.piece);let boss=r.type==='boss';state.reward=null;if(boss){state.currentNode=null;state.floor=7;state.screen='style';render();save()}else finishNode()}
function restHTML(){return `<h1 class="page-title">安全な中継点</h1><div class="panel"><div class="choice-grid rest-actions"><button class="choice btn" data-action="rest-heal"><span aria-hidden="true">✚</span><b>休息</b><small>最大HPの30%を回復（現在 ${state.hp}/${maxHp()}）</small></button><button class="choice ghost" data-action="rest-upgrade"><span aria-hidden="true">⬆</span><b>強化</b><small>デッキ内のカードを1枚アップグレード</small></button></div></div>`}
function finishRest(){finishNode()}
function generateShop(){let cards=randomCards(3),piece=randomPiece(),relic=randomRelic();return {cards,piece,relic,removed:false,bought:[]}}
function shopHTML(){let shop=state.shop;return `<h1 class="page-title">パケット商店</h1><div class="panel"><h2>カード</h2><div class="shop-grid">${shop.cards.map((id,i)=>`<div>${acquisitionCardHTML(id,i,'shop-card')}<br><button class="small-btn" data-action="buy-card" data-index="${i}" ${state.gold<55||shop.bought.includes('c'+i)?'disabled':''}>${shop.bought.includes('c'+i)?'購入済み':'¤55 で購入'}</button></div>`).join('')}</div><h2>特殊品</h2><div class="choice-grid">${shop.piece?`<button class="choice ghost" data-action="buy-piece" ${state.gold<90||shop.bought.includes('piece')?'disabled':''}><b>🧩 ${PIECES[shop.piece].name} · ¤90</b><small>${PIECES[shop.piece].effect}</small></button>`:''}${shop.relic?`<button class="choice ghost" data-action="buy-relic" ${state.gold<115||shop.bought.includes('relic')?'disabled':''}><b>${relicIconHTML(shop.relic)} ${RELICS[shop.relic].name} · ¤115</b><small>${RELICS[shop.relic].effect}</small></button>`:''}<button class="choice ghost" data-action="shop-remove" ${state.gold<75||shop.removed?'disabled':''}><b>カード削除 · ¤75</b><small>デッキから1枚除く</small></button></div><div class="section-actions"><button class="btn" data-action="leave-node">商店を出る</button></div></div>`}
function generateEvent(){return pick(['cache','fork','terminal','quarantine'])}
function eventHTML(){let id=state.event,data={cache:['📦','放棄されたキャッシュ','切れかけた記憶が残る小箱。安全に解析するか、容量ごと取り込むか。',[['解析する','カードを1枚獲得する。','event-card'],['取り込む','最大HP+5、現在HP-8。','event-hp'],['立ち去る','変化なし。','leave-node']]],fork:['🔀','分岐する回線','高速経路が見えるが、ノイズが混ざっている。',[['高速経路を通る','¤85を獲得、HP-10。','event-gold'],['安全経路を探す','HPを12回復。','event-heal'],['引き返す','変化なし。','leave-node']]],terminal:['🖥️','古い管理端末','失効した管理権限が一部だけ動いている。',[['カードを最適化','カードを1枚強化。','event-upgrade'],['システムを再起動','HPを8回復。','event-heal-small'],['触れない','変化なし。','leave-node']]],quarantine:['🧪','隔離されたコード片','破損したコード片の奥に有用な回路が見える。',[['回路を抜き取る','ピースを獲得、HP-6。','event-piece'],['記録を売る','¤55を獲得。','event-sell'],['封印する','変化なし。','leave-node']]]}[id];return `<h1 class="page-title">${data[0]} ${data[1]}</h1><p class="subtitle">${data[2]}</p><div class="panel choice-grid">${data[3].map(([label,detail,action])=>`<button class="choice ghost" data-action="${action}"><b>${label}</b><small>${detail}</small></button>`).join('')}</div>`}
function earnedForm(){const styles=HEROES[heroId()].styles;const counts=state.formUsage||{};const [first,second]=styles;return counts[first]||counts[second]?( (counts[first]||0)>=(counts[second]||0)?first:second):state.style?.form||'base'}
function styleCandidates(){let sort=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]).map(x=>x[0]);let els=sort(state.usage),roles=sort(state.roleUsage);return {els:els.length?els:['neutral'],roles:roles.length?roles:['攻撃']}}
function styleHTML(){let c=styleCandidates();let options=c.els.slice(0,2),style=HERO_STYLES[earnedForm()];return `<h1 class="page-title">スタイルチェンジ</h1><p class="subtitle">${style.name}</p><div class="panel">${style.effect?`<p>${style.effect}</p>`:''}<p>属性：${Object.entries(state.usage).map(([x,n])=>`${ELEMENT[x]} ${n}`).join(' / ')||'記録なし'}</p><p>役割：${Object.entries(state.roleUsage).map(([x,n])=>`${x} ${n}`).join(' / ')||'記録なし'}</p><div class="choice-grid">${options.map(el=>`<button class="choice btn" data-action="choose-style" data-element="${el}" data-role="${c.roles[0]}"><b>${ELEMENT[el]}／${c.roles[0]}スタイル</b><small>${styleEffect(el,c.roles[0])}</small></button>`).join('')}</div></div>`}
function styleEffect(el,role){return role==='攻撃'?`${ELEMENT[el]}属性の攻撃+2`:role==='防御'?`${ELEMENT[el]}属性の防御カードでガード+2`:role==='機動'?'毎ターン移動+1':'最初の支援カードでHP+2'}
function chooseStyle(el,role){state.style={el,role,form:earnedForm()};if(state.stage===2){endRun(true);return}state.stage++;state.floor=0;state.lane=1;state.map=freshMap();state.edges=freshEdges();state.path=[];state.usage={};state.roleUsage={};state.formUsage={};state.currentNode=null;state.screen='map';heal(12);render();save()}
function endRun(win){playSfx(win?'victory':'defeat');state.screen='end';state.won=win;if(!state.debugPreset)localStorage.removeItem(SAVE_KEY);render()}
function endHTML(){return `<h1 class="page-title">${state.won?'リフト修復完了':'接続断絶'}</h1><div class="summary"><div class="panel"><h2>到達</h2><b>${state.stage+1}-${Math.min(7,state.floor+1)}</b></div><div class="panel"><h2>戦闘勝利</h2><b>${state.stats.fights}</b></div><div class="panel"><h2>使用カード</h2><b>${state.stats.cards}</b></div><div class="panel"><h2>与えたダメージ</h2><b>${state.stats.damage}</b></div></div><div class="section-actions"><button class="btn" data-action="new-run">新しいランを始める</button></div>`}
function openModal(html){$('modalBody').innerHTML=html;$('modal').hidden=false}
function closeModal(){$('modal').hidden=true;$('modalBody').innerHTML=''}
function showDeck(mode='view'){
 if(!state)return;
 const title=mode.startsWith('upgrade')?'強化するカードを選択':mode==='remove'?'削除するカードを選択':'デッキ一覧';
 const canPreview=mode==='view'||mode.startsWith('upgrade');
 const list=state.deck.map((card,index)=>cardHTML(card,index,'deck-select',{mode,unavailable:mode.startsWith('upgrade')&&card.up})).join('');
 openModal(`<section id="deckGalleryView"><h2>${title} <span class="mini">${state.deck.length}枚</span></h2>${canPreview?'<p class="mini">右クリックで強化後を確認</p>':''}<div class="deck-gallery">${list}</div></section>`);
}
document.addEventListener('contextmenu',event=>{
 const source=event.target.closest('#deckGalleryView [data-action="deck-select"]');
 if(!source||source.dataset.mode==='remove')return;
 const card=state?.deck[Number(source.dataset.index)];
 if(!card)return;
 event.preventDefault();
 const gallery=$('deckGalleryView');
 const scrollPanel=gallery.closest('.modal-panel');
 const scrollTop=scrollPanel.scrollTop;
 const preview=version=>cardHTML(version,0,'preview',{preview:true});
 const before=card.up?'':`<div><p>強化前</p>${preview(card)}</div>`;
 gallery.hidden=true;
 gallery.insertAdjacentHTML('afterend',`<section id="deckUpgradePreview">
   <h2>強化プレビュー</h2>
   <div class="upgrade-comparison">${before}<div><p>${card.up?'強化済み':'強化後'}</p>${preview({...card,up:1})}</div></div>
   <button class="ghost" id="deckPreviewBack">← カード一覧に戻る</button>
 </section>`);
 const back=$('deckPreviewBack');
 back.onclick=()=>{
   $('deckUpgradePreview').remove();
   gallery.hidden=false;
   source.focus({preventScroll:true});
   scrollPanel.scrollTop=scrollTop;
 };
 back.focus({preventScroll:true});
 scrollPanel.scrollTop=0;
});
function showRelics(){if(!state)return;openModal(`<h2>レリック <span class="mini">${state.relics.length}個</span></h2><p class="mini">ラン中に持続する特殊効果です。強敵・ボスの撃破や商店で入手できます。</p><div class="relic-inventory">${state.relics.length?state.relics.map(id=>`<div class="relic-entry">${relicIconHTML(id)}<div><b>${RELICS[id].name}</b><p>${RELICS[id].effect}</p></div></div>`).join(''):'<p class="muted">レリックはまだありません。</p>'}</div>`)}
function rotated(shape,n){let a=shape.map(([x,y])=>{for(let i=0;i<n;i++)[x,y]=[-y,x];return [x,y]});let minX=Math.min(...a.map(z=>z[0])),minY=Math.min(...a.map(z=>z[1]));return a.map(([x,y])=>[x-minX,y-minY])}
function boardCells(){let occupied={};state.boardPlaced.forEach((p,pi)=>p.cells.forEach(([dx,dy])=>occupied[(p.y+dy)*4+p.x+dx]=pi));return occupied}
function boardHTML(){let occupied=boardCells();let cells=Array.from({length:16},(_,i)=>`<button class="board-cell ${occupied[i]!==undefined?'filled':''}" data-action="board-cell" data-index="${i}">${occupied[i]!==undefined?'◆':''}</button>`).join('');let pieces=state.pieces.map((id,i)=>`<button class="piece ${boardSelection===i?'active':''}" data-action="board-pick" data-index="${i}" ${state.boardPlaced.some(p=>p.index===i)?'disabled':''}><b>${PIECES[id].name}</b><br><small>${PIECES[id].effect} · ${PIECES[id].shape.length}マス</small></button>`).join('');let active=state.boardPlaced.map(p=>PIECES[p.id].effect).join(' / ')||'なし';return `<h2>コアボード 4×4</h2><p class="mini">ピースを選び、左上にしたいマスを押して配置。配置済みマスを押すと外せます。</p><div class="board-wrap"><div><div class="board">${cells}</div><div class="section-actions"><button class="small-btn" data-action="board-rotate">回転 ↻</button><button class="small-btn" data-action="board-clear">全て外す</button></div></div><div class="piece-list">${pieces||'<p class="muted">ピースは戦闘や商店で入手します。</p>'}</div></div><p class="mini">発動中：${active}</p><p class="toast">${specialStyle()?'特殊スタイル：'+specialStyle().name+'（'+specialStyle().effect+'）':'バグ：高速クロック＋予備バッテリーを隣接。シャドー：経路キャッシュを外周に置き、属性プリズムを隣接。'}</p>${state.screen==='rest'?'<button class="btn" data-action="finish-rest">調整を終えて進む</button>':''}`}
function showBoard(){if(!state)return;boardSelection=null;boardRotation=0;openModal(boardHTML())}
function refreshBoard(){openModal(boardHTML());updateHeader();if(state.screen==='battle'){const form=heroStyle();if(['bug','shadow'].includes(form))animateHero(form);armedMoveIndex=null;state.battle.hand.forEach(c=>{if(!Number.isInteger(c.bugCost))bugCost(c)});render()}}
function placePiece(i){let occupied=boardCells();if(occupied[i]!==undefined){state.boardPlaced.splice(occupied[i],1);refreshBoard();save();return}if(boardSelection===null)return;let id=state.pieces[boardSelection],shape=rotated(PIECES[id].shape,boardRotation),x=i%4,y=Math.floor(i/4);let used=new Set(state.boardPlaced.flatMap(p=>p.cells.map(([dx,dy])=>`${p.x+dx},${p.y+dy}`)));if(shape.some(([dx,dy])=>x+dx>=4||y+dy>=4||used.has(`${x+dx},${y+dy}`))){$('modalBody').insertAdjacentHTML('beforeend','<p class="toast">そこには配置できません。</p>');return}state.boardPlaced.push({id,index:boardSelection,x,y,cells:shape});boardSelection=null;boardRotation=0;refreshBoard();save()}
function showHelp(){openModal(`<h2>遊び方</h2><ol class="help"><li>マップの光るノードを選び、ステージのボスを目指します。HPとデッキはランを通じて持ち越します。</li><li>戦闘は左の自陣3×3、右の敵陣3×3。カードを敵陣の光るマスへドラッグすると効果を使います。</li><li>カードを自陣の光る隣接マスへドラッグすると、そのカードを捨てて指定の矢印方向へ移動します。移動にエネルギーは不要です。</li><li>カードを効果または移動に使うたび、敵の反撃カウントが1減ります。0になると自分の行動中でも予告範囲を攻撃します。ターン終了でも敵は攻撃します。</li><li>カードに触れると攻撃範囲が光ります。敵が射程内なら命中。炎→木→雷→水→炎で有利になります。</li><li>戦闘後にカードを選択し、強敵やボスからレリック、戦闘からコアボード用ピースを獲得できます。</li><li>ボス後は使用したカードの属性と役割に応じてスタイルを変えます。進行はブラウザに自動保存されます。</li></ol>`) }
function eventResolve(action){switch(action){case 'event-card':state.deck.push(entry(pick(randomCards(1))));break;case 'event-hp':state.maxHp+=5;state.hp=Math.max(1,state.hp-8);break;case 'event-gold':addGold(85);state.hp=Math.max(1,state.hp-10);break;case 'event-heal':heal(12);break;case 'event-heal-small':heal(8);break;case 'event-piece':{let p=randomPiece();if(p)state.pieces.push(p);state.hp=Math.max(1,state.hp-6);break}case 'event-sell':addGold(55);break;case 'event-upgrade':showDeck('upgrade-event');return}finishNode()}
function buy(action,index){let shop=state.shop;if(action==='buy-card'){if(state.gold<55||shop.bought.includes('c'+index))return;addGold(-55);state.deck.push(entry(shop.cards[index]));shop.bought.push('c'+index)}else if(action==='buy-piece'){if(state.gold<90||shop.bought.includes('piece')||!shop.piece)return;addGold(-90);state.pieces.push(shop.piece);shop.bought.push('piece')}else if(action==='buy-relic'){if(state.gold<115||shop.bought.includes('relic')||!shop.relic)return;addGold(-115);addRelic(shop.relic);shop.bought.push('relic')}render();save()}
function onDeckSelect(index,mode){if(mode==='view')return;if(mode==='upgrade'||mode==='upgrade-event'){if(state.deck[index].up)return;state.deck[index].up=1;closeModal();if(mode==='upgrade-event')finishNode();else finishRest()}else if(mode==='remove'){state.deck.splice(index,1);state.shop.removed=true;addGold(-75);closeModal();render();save()}}
$('audioButton').onclick=openAudioSettings;
document.addEventListener('click',startAudio,{capture:true});
document.addEventListener('keydown',startAudio,{capture:true});
$('deckButton').onclick=()=>showDeck();$('boardButton').onclick=showBoard;$('helpButton').onclick=showHelp;$('modalClose').onclick=closeModal;
let cardDrag=null,suppressCardClick=false;
function finishCardDrag(){if(!cardDrag)return;cardDrag.ghost?.remove();cardDrag.source?.classList.remove('drag-source');document.querySelectorAll('.tile.drop-hover,[data-synthesis-drop].drop-hover').forEach(t=>t.classList.remove('drop-hover'));cardDrag=null}
document.addEventListener('pointerdown',e=>{let card=e.target.closest('.screen-battle .hand [data-action="select-card"]');if(!card||e.button!==0||state?.battle?.phase!=='player')return;cardDrag={index:+card.dataset.index,startX:e.clientX,startY:e.clientY,source:card,ghost:null}});
document.addEventListener('pointermove',e=>{if(!cardDrag)return;let d=cardDrag;if(!d.ghost&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)>7){d.ghost=d.source.closest('.battle-card').cloneNode(true);d.ghost.classList.add('drag-ghost');d.source.closest('.hand').append(d.ghost);d.source.classList.add('drag-source');armedMoveIndex=d.index;playSfx('card-select');hoverCard=null;updateCardPreview()}if(d.ghost){d.ghost.style.left=`${e.clientX}px`;d.ghost.style.top=`${e.clientY}px`;document.querySelectorAll('.tile.drop-hover,[data-synthesis-drop].drop-hover').forEach(t=>t.classList.remove('drop-hover'));const below=document.elementFromPoint(e.clientX,e.clientY);const tile=below?.closest('#battleGrid [data-cell]');const tray=below?.closest('[data-synthesis-drop]');if(tile?.matches('.target,.move-target,.skill-target'))tile.classList.add('drop-hover');if(tray&&canStageSynthesis(state.battle.hand[d.index]))tray.classList.add('drop-hover');e.preventDefault()}});
document.addEventListener('pointerup',e=>{if(!cardDrag)return;let d=cardDrag,dragged=!!d.ghost,below=dragged?document.elementFromPoint(e.clientX,e.clientY):null,tile=below?.closest('#battleGrid [data-cell]');finishCardDrag();if(dragged){suppressCardClick=true;setTimeout(()=>suppressCardClick=false,0);if(below?.closest('[data-synthesis-drop]')&&stageSynthesisCard(d.index))return;if(tile&&dropCard(d.index,+tile.dataset.cell))return;playSfx('ui-error');armedMoveIndex=null;hoverCard=null;updateCardPreview()}});
document.addEventListener('pointercancel',()=>{finishCardDrag();armedMoveIndex=null;if(state?.screen==='battle')updateCardPreview()});
document.addEventListener('click',e=>{let button=e.target.closest('[data-action]');if(!button)return;let action=button.dataset.action,index=+button.dataset.index;if(action==='select-card'&&suppressCardClick){suppressCardClick=false;return}switch(action){case 'new-run':playSfx('ui-confirm');closeModal();renderHeroSelect();break;case 'choose-hero':if(Object.hasOwn(HEROES,button.dataset.hero))newRun(button.dataset.hero);break;case 'show-map':if(state&&state.screen!=='map'){openModal(`<div class="route-preview">${mapHTML(true)}</div>`);const sc=$('mapScroll');if(sc)sc.scrollTop=sc.scrollHeight}break;case 'to-title':state=null;render();break;case 'show-relics':showRelics();break;case 'continue':loadRun();break;case 'node':enterNode(+button.dataset.floor,+button.dataset.lane);break;case 'tile':if(armedMoveIndex!==null){if(!dropCard(armedMoveIndex,+button.dataset.cell)){playSfx('ui-error');log('光るマスへカードを置いてください。')}}else if(+button.dataset.cell%6<3)movePlayer(+button.dataset.cell);break;case 'open-debug':if(!state||state.debugPreset||state.screen==='end')showDebugMenu();break;case 'debug-start':startDebugBattle(button.dataset.preset);break;case 'debug-hand':debugHand();break;case 'debug-resources':debugResources();break;case 'debug-exit':exitDebug();break;case 'stage-material':stageSynthesisCard(index);break;case 'return-material':returnSynthesisCard(index);break;case 'synthesize':synthesizeCard(button.dataset.recipe);break;case 'select-card':armedMoveIndex=armedMoveIndex===index?null:index;if(armedMoveIndex!==null)playSfx('card-select');hoverCard=null;updateCardPreview();break;case 'toggle-battle-log':{let panel=document.getElementById('battleLog');panel.hidden=!panel.hidden;break}case 'battle-board':showBoard();break;case 'battle-help':showHelp();break;case 'battle-draw':showBattlePile('draw');break;case 'battle-discard':showBattlePile('discard');break;case 'end-turn':endTurn();break;case 'reward-card':resolveReward(index);break;case 'choose-relic':chooseRelic(button.dataset.relic);break;case 'reward-skip':resolveReward(null);break;case 'rest-heal':heal(Math.ceil(maxHp()*.3));finishRest();break;case 'rest-upgrade':showDeck('upgrade');break;case 'buy-card':case 'buy-piece':case 'buy-relic':buy(action,index);break;case 'shop-remove':if(state.gold>=75&&!state.shop.removed)showDeck('remove');break;case 'leave-node':finishNode();break;case 'event-card':case 'event-hp':case 'event-gold':case 'event-heal':case 'event-heal-small':case 'event-piece':case 'event-sell':case 'event-upgrade':eventResolve(action);break;case 'choose-style':chooseStyle(button.dataset.element,button.dataset.role);break;case 'deck-select':onDeckSelect(index,button.dataset.mode);break;case 'board-pick':boardSelection=index;boardRotation=0;refreshBoard();break;case 'board-rotate':if(boardSelection!==null){boardRotation=(boardRotation+1)%4;refreshBoard()}break;case 'board-clear':state.boardPlaced=[];refreshBoard();save();break}});
document.addEventListener('mouseover',e=>{let b=e.target.closest('[data-action="select-card"]');if(b&&state?.screen==='battle'&&!cardDrag?.ghost){let i=+b.dataset.index;if(i!==hoverCard){hoverCard=i;renderBattleGrid(true)}}});
document.addEventListener('mouseout',e=>{let b=e.target.closest('[data-action="select-card"]');if(b&&!b.contains(e.relatedTarget)&&state?.screen==='battle'&&!cardDrag?.ghost){hoverCard=null;renderBattleGrid(true)}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){const back=$('deckPreviewBack');if(back)back.click();else closeModal()}});
render();
