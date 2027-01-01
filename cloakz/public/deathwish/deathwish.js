(() => {
 const $ = selector => document.querySelector(selector);
 const availability = $('#availability');
 $('.down').remove();
 $('#download').addEventListener('click',()=>$('.faq details').open=true);
 const cards=[
  ['Last Rites','rites','In Storybook, play this when a knight falls. The first player to claim the hand takes one random card. Only the winner spends Last Rites.'],
  ['Order of the Rose','lily','The blue and gold fleur-de-lis marks the back of the Storybook deck. The faces of your cards stay hidden from the other knights.'],
  ['Chain','chain','Interrupt a skip and force your rival to draw. Watch for Chain to rise from your hand.']
 ];
 const screens=[
  ['gauntlets','A glimpse of the future','Armored hands raise Oracle in front of the knights at the round table'],
  ['rose','Order of the Rose','The Crimson Knight on the Storybook character selection screen'],
  ['rites','Last Rites','The golden bell card rises after the Ivory Knight falls'],
  ['knights','Around the table','Eight knights seated around the new tavern table'],
  ['collapse','A fallen knight','The Crimson Knight slumps forward in the spectator view'],
  ['reaper-draw','A deadly draw','The Reaper appears across the table from the Sapphire Knight']
 ];
 const film='<video controls playsinline muted autoplay aria-label="Silent Storybook gameplay showing gauntlets, knights and Last Rites" src="assets/storybook.mp4"></video><h2 id="modal-title">Storybook · Offline gameplay</h2>';
 const entry=(a,b,c)=>'<div class="face '+b+'"></div><h2 id="modal-title">'+a+'</h2><p>'+c+'</p>';
 window.gameViewer({screens,cards,entry,availability,film});
})();
