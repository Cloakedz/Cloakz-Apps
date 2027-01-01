(() => {
 const screens=[
  ['moonfall','The gates of Moonfall','Ghosts pour into a winding lane lined with towers and spell effects'],
  ['frost','The Frost Gallery','Defenders hold the icy seventeenth floor of the Haunted Tower'],
  ['roster','Choose a hero','The six heroes and their abilities on the hero selection scroll'],
  ['scythe','Silas on watch','Silas swings his glowing green scythe at approaching ghosts'],
  ['upgrades','Tower upgrades','A tower’s range and its three upgrade paths'],
  ['pond','The Moonfall pond','Towers guard the path around the pond']
 ];
 const heroes=[
  ['Vesper','Moon Cleave','Sweep a moonlit blade through nearby ghosts.'],
  ['Isolde','Deep Freeze','Freeze ghosts across the map. Bosses resist the cold.'],
  ['Bram','Briar Snare','Grow thorny briars in the path of the lead ghost.'],
  ['Nyra','Eclipse','Mark ghosts to increase the damage they take.'],
  ['Carmine','Blood Tide','Drain up to six ghosts and restore lives with each kill.'],
  ['Silas','Last Rites','Cut through a crowd and finish weakened ghosts with a sweep of the scythe.']
 ];
 const entry=(name,power,desc)=>'<div class="sprite" aria-hidden="true" style="background-image:url(assets/'+name+'.webp)"></div><h2 id="modal-title">'+name+'</h2><strong>'+power+'</strong><p>'+desc+'</p>';
 const steps='<li>Save the 4.56 MB launcher in a folder you can keep.</li><li>Allow room for a 403 MB game download and its extracted files.</li><li>Choose Play to start. Everyone in your co-op room needs the same version.</li>';
 const release={sha256:'ab0c65b27291af97c253a1072875946593deb5345b40a4fd4484638b1ffef50b'};
 window.gameViewer({screens,cards:heroes,entry,steps,release,availability:document.querySelector('#availability')});
})();
