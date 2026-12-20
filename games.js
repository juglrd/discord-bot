import { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';

const sessions = new Map();
const colour = 0x25242a;
const games = [
  {label:'Rock Paper Scissors',value:'rps',description:'Challenge Chug to a quick round.'},
  {label:'Dice',value:'dice',description:'Roll a die and see what you get.'},
  {label:'Roulette',value:'roulette',description:'A harmless luck-based spin.'},
  {label:'Death Wheel',value:'wheel',description:'Spin the elimination wheel — just for fun.'},
  {label:'Guess the Word',value:'word',description:'Can you guess the hidden word?'},
  {label:'Guess the Country',value:'country',description:'Identify a country from its flag.'},
  {label:'Guess the Colour',value:'color',description:'Name the colour shown.'},
  {label:'Find the Emoji',value:'emoji',description:'Find the matching emoji.'},
  {label:'Text Reverse',value:'reverse',description:'Reverse the displayed word.'},
  {label:'Fast Click',value:'click',description:'Be the first to hit the button.'}
];

export function createPlayCommand(){return new SlashCommandBuilder().setName('play').setDescription('Open Chug mini-games');}
function gameEmbed(title,description){return new EmbedBuilder().setColor(colour).setTitle('🎮  '+title).setDescription(description).setFooter({text:'Chug Games · No real-money stakes'});}
function button(id,label,style=ButtonStyle.Secondary){return new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);}
function answerModal(id,title,label,placeholder){return new ModalBuilder().setCustomId('play:answer:'+id).setTitle(title).addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('answer').setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(80).setRequired(true).setPlaceholder(placeholder)));}
function normalize(s){return String(s||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');}
function makeChallenge(type){
  if(type==='word'){const words=['lantern','planet','thunder','library','diamond','journey','coconut','volcano','puzzle','horizon'];const answer=words[Math.floor(Math.random()*words.length)];return {answer,title:'Guess the Word',hint:'A word with **'+answer.length+' letters**. Submit your guess.'};}
  if(type==='country'){const choices=[['🇯🇵','Japan'],['🇬🇭','Ghana'],['🇧🇷','Brazil'],['🇨🇦','Canada'],['🇳🇴','Norway'],['🇰🇪','Kenya'],['🇫🇷','France'],['🇰🇷','South Korea'],['🇲🇽','Mexico'],['🇳🇿','New Zealand']];const [flag,answer]=choices[Math.floor(Math.random()*choices.length)];return {answer,title:'Guess the Country',hint:'Which country does this flag belong to?\n\n# '+flag+'\n\nSubmit your answer.'};}
  if(type==='color'){const choices=['red','blue','green','yellow','purple','orange','pink','black','white'];const answer=choices[Math.floor(Math.random()*choices.length)];const hex={red:'#E74C3C',blue:'#3498DB',green:'#2ECC71',yellow:'#F1C40F',purple:'#9B59B6',orange:'#E67E22',pink:'#FF69B4',black:'#111111',white:'#FFFFFF'}[answer];return {answer,title:'Guess the Colour',hint:'What colour is this?\n\n'+hex+'\n\nType the colour name.'};}
  if(type==='emoji'){const choices=['🍉','🦊','🎧','🌙','🧩','🚀','🍄','🦋','🏀','🍕'];const answer=choices[Math.floor(Math.random()*choices.length)];const options=[answer,...choices.filter(x=>x!==answer).sort(()=>Math.random()-.5).slice(0,3)].sort(()=>Math.random()-.5);return {answer,title:'Find the Emoji',hint:'Find the matching emoji in the choices below.',options};}
  const words=['discord','chug','keyboard','gaming','midnight','silver'];const answer=words[Math.floor(Math.random()*words.length)];return {answer,title:'Text Reverse',hint:'Type this text backwards:\n\n**'+answer.split('').reverse().join('')+'**'};
}
async function launch(i,type){
  const id=i.id,ownerId=i.user.id;let embed,rows=[],state={type,ownerId,channelId:i.channelId,createdAt:Date.now()};
  if(type==='rps'){embed=gameEmbed('Rock Paper Scissors','Choose your move. Chug will pick one too.');rows=[new ActionRowBuilder().addComponents(button('play:move:'+id+':rock','🪨 Rock'),button('play:move:'+id+':paper','📄 Paper'),button('play:move:'+id+':scissors','✂️ Scissors'))];}
  else if(type==='dice'){embed=gameEmbed('Dice','Roll a six-sided die. Your result will be revealed.');rows=[new ActionRowBuilder().addComponents(button('play:roll:'+id,'Roll dice',ButtonStyle.Primary))];}
  else if(type==='roulette'||type==='wheel'){embed=gameEmbed(type==='wheel'?'Death Wheel':'Roulette','Spin to reveal your random result. No betting or real-world stakes.');rows=[new ActionRowBuilder().addComponents(button('play:spin:'+id,'Spin',ButtonStyle.Primary))];}
  else if(type==='click'){embed=gameEmbed('Fast Click','First person to press the button wins. Ready?');rows=[new ActionRowBuilder().addComponents(button('play:fast:'+id,'CLICK!',ButtonStyle.Success))];state.open=true;}
  else{state.challenge=makeChallenge(type);embed=gameEmbed(state.challenge.title,state.challenge.hint);if(type==='emoji')rows=[new ActionRowBuilder().addComponents(state.challenge.options.map((x,n)=>button('play:emoji:'+id+':'+n,x)))];else rows=[new ActionRowBuilder().addComponents(button('play:guess:'+id,'Submit answer',ButtonStyle.Primary))];}
  const msg=await i.channel.send({embeds:[embed],components:rows});state.messageId=msg.id;state.message=msg;state.answer=state.challenge?.answer;state.choices=state.challenge?.options;sessions.set(id,state);
  if(type==='click')setTimeout(async()=>{const current=sessions.get(id);if(!current?.open)return;current.open=false;sessions.delete(id);await msg.edit({embeds:[gameEmbed('Fast Click','Nobody clicked in time. Try again!')],components:[]}).catch(()=>{});},20000);
  return i.reply({content:'Your game is live: '+msg.url,ephemeral:true});
}
export async function handlePlayInteraction(i){
  if(i.isChatInputCommand()&&i.commandName==='play'){const embed=gameEmbed('Mini-games','Choose a game from the menu below.\n\n**Quick games** · RPS, Dice, Roulette\n**Challenges** · Guessing, memory and speed games');const menu=new StringSelectMenuBuilder().setCustomId('play:select').setPlaceholder('Choose a game').addOptions(games.map(g=>({label:g.label,value:g.value,description:g.description})));return i.reply({embeds:[embed],components:[new ActionRowBuilder().addComponents(menu)],ephemeral:true});}
  if(!i.customId?.startsWith('play:'))return false;
  if(i.isStringSelectMenu()&&i.customId==='play:select'){const type=i.values[0];if(!games.some(g=>g.value===type))return i.reply({content:'That game is unavailable.',ephemeral:true});return launch(i,type);}
  const parts=i.customId.split(':'),action=parts[1],id=parts[2],state=sessions.get(id);
  if(!state||state.messageId!==i.message?.id)return i.reply({content:'This game has ended or expired. Start another with /play.',ephemeral:true});
  if(action!=='fast'&&state.ownerId!==i.user.id)return i.reply({content:'Only the person who started this game can play this round.',ephemeral:true});
  if(action==='guess')return i.showModal(answerModal(id,state.challenge.title,'Your answer','Type your answer here...'));
  if(action==='emoji'){const picked=Number(parts[3]),correct=state.choices?.[picked]===state.answer;sessions.delete(id);return i.update({embeds:[gameEmbed('Find the Emoji',correct?'✅ Correct! You found '+state.answer+'.':'❌ Not quite. The answer was '+state.answer+'.')],components:[]});}
  if(action==='move'){const player=parts[3],bot=['rock','paper','scissors'][Math.floor(Math.random()*3)];const win=player===bot?'draw':(player==='rock'&&bot==='scissors'||player==='paper'&&bot==='rock'||player==='scissors'&&bot==='paper')?'win':'loss';sessions.delete(id);return i.update({embeds:[gameEmbed('Rock Paper Scissors','You chose **'+player+'**. Chug chose **'+bot+'**.\n\n'+(win==='draw'?'🤝 It is a draw!':win==='win'?'🏆 You win!':'Chug wins this round.'))],components:[]});}
  if(action==='roll'){const value=1+Math.floor(Math.random()*6);sessions.delete(id);return i.update({embeds:[gameEmbed('Dice','🎲 You rolled a **'+value+'**.')],components:[]});}
  if(action==='spin'){const result=state.type==='wheel'?['Safe','Out','Safe','Safe','Out','Safe'][Math.floor(Math.random()*6)]:['Red','Black','Green'][Math.floor(Math.random()*3)];sessions.delete(id);return i.update({embeds:[gameEmbed(state.type==='wheel'?'Death Wheel':'Roulette','The wheel landed on **'+result+'**.')],components:[]});}
  if(action==='fast'){if(!state.open)return i.reply({content:'This round has already ended.',ephemeral:true});state.open=false;sessions.delete(id);return i.update({embeds:[gameEmbed('Fast Click','🏆 '+i.user+' was first to click!')],components:[]});}
  return false;
}
export async function handlePlayModal(i){
  if(!i.customId?.startsWith('play:answer:'))return false;const id=i.customId.split(':').pop(),state=sessions.get(id);if(!state)return i.reply({content:'This challenge has expired. Start another with /play.',ephemeral:true});if(state.ownerId!==i.user.id)return i.reply({content:'Only the player who started this challenge can answer.',ephemeral:true});
  const answer=(i.fields.getTextInputValue('answer')||'').trim(),correct=normalize(answer)===normalize(state.answer);sessions.delete(id);await state.message.edit({embeds:[gameEmbed(state.challenge.title,correct?'✅ Correct! The answer was **'+state.answer+'**.':'❌ Not quite. The answer was **'+state.answer+'**.')],components:[]}).catch(()=>{});return i.reply({content:correct?'Correct! Nice one.':'Not quite — the answer was '+state.answer+'.',ephemeral:true});
}