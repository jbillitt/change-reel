// Scene variants: the concrete scene a genre plays, with its blocking. A genre names a kind of film;
// a variant says what actually happens on the set, who moves where, and the physical beat it lands on.
// `needs` is checked by critique.mjs: a cast kind, prop kind, action, "swarm" or "crowd" the reel must use.
export const VARIANTS = {
  sportscast: [
    { id: 'five-a-side', scene: 'A football match in full flow, called by two commentators in a booth.', blocking: 'Players run plays across the pitch and pass the ball (the request) between them; the stands are a swarm that cheers on the goal. Cut between the booth and the pitch. One commentator is giddy, the other is dry.', needs: ['run', 'swarm'] },
    { id: 'relay', scene: 'A relay race where the baton is the request.', blocking: 'Runners sprint their legs and hand the baton on; under the new rule one runner cuts across the infield. The commentators lean in for the photo finish, and the stands erupt.', needs: ['run', 'swarm'] },
    { id: 'penalty', scene: 'A penalty shoot-out, one kick per case.', blocking: 'Each case walks up, places the ball and shoots; the keeper dives. The commentators argue each kick, and the last one is the flag-off path, which scores the old way.', needs: ['run', 'crowd'] },
  ],
  'nature-doc': [
    { id: 'migration', scene: 'A herd on its old migration route meets a new river crossing.', blocking: 'A swarm herd streams along the old path; a scout turns, sniffs and leads them to the new crossing. The whispering narrator is joined by a field presenter crouched in the grass.', needs: ['swarm'] },
    { id: 'courtship', scene: 'A courtship display: one creature shows off for a mate that only wants the facts.', blocking: 'The suitor struts, spins and puffs up; the chooser walks past it to the plain one that does the job. The presenter winces at the camera.', needs: ['spin'] },
    { id: 'predator', scene: 'A predator stalks the slow path and goes hungry.', blocking: 'The predator sneaks up on a herd that the new rule moves away just in time. It pounces on nothing, and the narrator and presenter hold their breath.', needs: ['sneak'] },
  ],
  heist: [
    { id: 'crew-brief', scene: 'The boss walks the crew through the plan on a table model.', blocking: 'Crew circle the table; each member steps up to act their part. One gets it wrong, then cut to the job running exactly as planned, the loot passed hand to hand.', needs: ['carry'] },
    { id: 'laser-floor', scene: 'Crossing a vault floor full of tripwires.', blocking: 'A thief contorts through lasers on the old route while a second one simply walks round on the new path, holding the door open.', needs: ['sneak'] },
    { id: 'getaway', scene: 'The getaway, where the route changes mid-chase.', blocking: 'The crew run out with the bag, the driver swerves to the new road, and the pursuers carry on down the old one.', needs: ['run'] },
  ],
  auction: [
    { id: 'bidding-war', scene: 'A live auction: the auctioneer at the rostrum takes bids on one lot from a seated room.', blocking: 'Bidders shoot up from their seats in turn; the new part outbids the room, the gavel comes down, and it walks up to claim the lot. With the flag off, the old part, another bidder in the room, wins it instead. No crowns or costumes that are not at an auction.', needs: ['stand', 'carry'] },
    { id: 'lot-reveal', scene: 'A shabby lot is revealed as the prize.', blocking: 'Porters carry the lot to the stand, whip off the cover, and the room gasps and stands. A sceptic slumps in their chair.', needs: ['carry'] },
  ],
  wrestling: [
    { id: 'tag-team', scene: 'A tag-team match: the old part tags out to the new one.', blocking: 'The champion swaggers round the ring and gets flattened; the partner slaps the tag, leaps in and finishes it. The crowd swarm erupts.', needs: ['topple', 'swarm'] },
    { id: 'promo', scene: 'A backstage promo where the challenger calls out the champion.', blocking: 'The challenger paces and shouts into a microphone; the champion walks in behind, and the interviewer backs out of frame.', needs: ['walk'] },
  ],
  bakeoff: [
    { id: 'showstopper', scene: 'The showstopper round: a chef rushes to finish while the judges circle.', blocking: 'Chefs dash between bench and oven; one bake collapses (topple). The judges walk the line, taste and pronounce.', needs: ['run', 'topple'] },
    { id: 'technical', scene: 'The technical: everyone gets the same bare recipe.', blocking: 'Bakers peek at each other\'s benches; one copies, one panics. Judging is blind, so the plain bake wins and its baker does a double-take.', needs: ['double-take'] },
  ],
  awards: [
    { id: 'acceptance', scene: 'An acceptance speech that thanks everyone except the part that did the work.', blocking: 'An awards stage with a podium and a seated audience in rows below it (a field, not stadium stands). The winner climbs the steps and grips the trophy; the real hero waves from the back and is ignored until the presenter walks the trophy over.', needs: ['carry', 'podium', 'trophy'] },
    { id: 'wrong-envelope', scene: 'The wrong winner is read out.', blocking: 'The wrong winner is halfway through the speech when a stagehand runs on with the right card. A slow, awkward swap of places.', needs: ['run'] },
  ],
  mecha: [
    { id: 'combine', scene: 'Small robots combine into one big one.', blocking: 'Cast: pilots are people in flight suits; the mech is a robot at scale 4 or more, towering over the street. Units run in from the corners, jump and stack (rise) into one; the giant takes one stomp towards the threat, and the city crowd scatters.', needs: ['stomp'] },
    { id: 'pilot-handover', scene: 'A rookie takes the controls mid-battle.', blocking: 'A giant mech (a robot at scale 4 or more) stands in the hangar; the pilots are people. The veteran climbs out of the cockpit, the rookie climbs in, and the mech wobbles, then walks straight.', needs: ['walk'] },
  ],
  trailer: [
    { id: 'in-a-world', scene: 'A blockbuster trailer, one rising beat per cut.', blocking: 'A hero walks towards camera in slow motion; quick cuts of explosions, crowds and a door slamming; then a title and a last joke line.', needs: ['walk'] },
  ],
  shakespeare: [
    { id: 'balcony', scene: 'A balcony scene: one lover below, one above, and the change keeps them apart.', blocking: 'One character climbs to the battlements and leans out; the other kneels below with arms spread. A third barges in from the side and breaks the moment.', needs: ['walk'] },
    { id: 'duel', scene: 'A sword duel in the great hall over who owns the request.', blocking: 'Two characters circle, lunge and parry across the hall; the court presses back. One is struck, staggers through a death speech that runs too long, and topples. The winner carries the request off.', needs: ['topple', 'carry'] },
    { id: 'soliloquy', scene: 'A soliloquy to a skull, interrupted.', blocking: 'The lead paces and turns, addressing a skull (the old code) held at arm\'s length. A guard walks in on the speech halfway, and the lead pretends to be doing something else.', needs: ['walk', 'double-take'] },
    { id: 'witches', scene: 'Three witches at a cauldron foretell the change.', blocking: 'Three witches circle the cauldron chanting in turn; smoke rises. The hero walks in, hears a prophecy that is just the diff, and backs out slowly.', needs: ['walk'] },
  ],
  courtroom: [
    { id: 'cross', scene: 'A cross-examination that breaks the witness.', blocking: 'Counsel strides from the bench to the witness box, slams the exhibit down, and the witness crumples. The gallery stands and the judge gavels.', needs: ['walk', 'slump'] },
    { id: 'surprise-witness', scene: 'A surprise witness walks in through the back doors.', blocking: 'Doors open, the witness walks the length of the room, the gallery turns as one, and opposing counsel slumps.', needs: ['walk'] },
  ],
  'estate-agent': [
    { id: 'viewing', scene: 'An agent sells a wreck to buyers who can see it is a wreck.', blocking: 'The agent walks the buyers room to room, sweeping their arms at features; a plank gives way under one buyer. The agent does not pause.', needs: ['walk', 'fall'] },
  ],
  weather: [
    { id: 'green-screen', scene: 'A forecaster with a map that keeps changing behind them.', blocking: 'The forecaster strides across the map pointing at fronts; the map moves and they chase it; a co-host cuts in from the studio.', needs: ['walk'] },
  ],
  'horse-racing': [
    { id: 'final-furlong', scene: 'The final furlong, called by two commentators.', blocking: 'A field of horses with jockeys (a stream swarm of figure horse) gallops along the rail past the grandstand; the favourite fades and an outsider on the inside line comes through. The commentators call it from the box; the crowd swarm stands and roars.', needs: ['swarm'] },
  ],
  'quiz-show': [
    { id: 'buzzer', scene: 'A buzzer round where one contestant answers before the question finishes.', blocking: 'Gameshow set, studio audience clothed and seated as a crowd. The host stays at the podium and every contestant stays behind theirs from the first line to the last; nobody walks into shot. Buzzers slam, lights flash; the champion answers early and the host double-takes. Contestants are people (a nerd, a jock, a retiree): no robots.', needs: ['gameshow', 'startled'] },
    { id: 'final-question', scene: 'The final question for the jackpot, under the lights.', blocking: 'The lights dim to one spotlight on the last contestant; the clock ticks on the screen; the host reads slowly; the contestant thinks, then answers; confetti and the audience on its feet.', needs: ['gameshow', 'think', 'swarm'] },
  ],
  infomercial: [
    { id: 'but-wait', scene: 'A late-night infomercial: the old way is a disaster in black and white.', blocking: 'A clumsy actor drops everything on the old way (topple); the presenter strides in with the new one and the studio audience gasps. Shopping-channel text throughout: a channel bug, a flash title (BUT WAIT!, CALL NOW!) with a price line, and a lower third naming the product.', needs: ['topple'] },
  ],
  noir: [
    { id: 'office-visit', scene: 'A client walks into the detective\'s office with a case.', blocking: 'The door swings, the client crosses to the desk, the detective leans back. A slow walk to the window for the reveal line.', needs: ['walk'] },
    { id: 'stakeout', scene: 'A stakeout in the rain that finally pays off.', blocking: 'Two detectives in a doorway; the suspect walks past, and one detective tails them down the street.', needs: ['sneak'] },
  ],
  'mission-control': [
    { id: 'go-no-go', scene: 'A go/no-go poll; one station says no.', blocking: 'Mission control is a room on the ground (the bunker set: desks, monitors, a big wall screen), never in space. The flight director walks the room; each station stands to answer; the holdout is overruled with one fact; the launch rises on the big screen. Anyone in space is a voice on the loop or a separate scene in orbit.', needs: ['walk', 'launch'] },
  ],
  western: [
    { id: 'showdown', scene: 'A high-noon showdown between the old path and the new.', blocking: 'Two figures walk to their marks down the main street; townsfolk duck behind barrels; one quick draw, and the other topples.', needs: ['walk', 'topple'] },
    { id: 'saloon', scene: 'A stranger walks into the saloon and the room goes quiet.', blocking: 'The doors swing, the piano stops, the stranger crosses to the bar, and the regulars back away.', needs: ['walk'] },
  ],
  soap: [
    { id: 'reveal', scene: 'A family dinner where a secret comes out.', blocking: 'Someone stands, the table turns, a glass topples, a door slams on the way out, and the camera pushes in on one face.', needs: ['walk', 'double-take'] },
  ],
  'dating-show': [
    { id: 'choice', scene: 'A game-show date: three suitors at podiums, the chooser on the far side of a privacy screen.', blocking: 'Each suitor answers the chooser\'s question from their podium; the chooser listens behind the screen; the host walks round the screen for the reveal and the plain suitor steps out.', needs: ['walk', 'gameshow'] },
  ],
  'audio-guide': [
    { id: 'gallery', scene: 'A museum audio guide that talks over the visitors.', blocking: 'Visitors shuffle from exhibit to exhibit as the guide drones; one wanders off to the new wing and finds the real thing.', needs: ['walk'] },
  ],
  'ghost-tour': [
    { id: 'haunting', scene: 'A ghost tour of a haunted house, where the ghost is the old code.', blocking: 'Haunted set. The guide (kind guide, lantern) leads a tour group of ordinary people (a nerd with a backpack, a couple, a biker) through the hall; the portraits watch; a ghost rises from behind a dust sheet; the tourists cling together and the guide carries on talking as if this happens every night.', needs: ['haunted', 'walk', 'startled'] },
    { id: 'seance', scene: 'A seance in the haunted house asks the old code a question.', blocking: 'Haunted set. The group sits round a table holding hands, candles guttering; the medium rolls their eyes back; the chandelier sways; the ghost answers with a fact and everyone screams and runs.', needs: ['haunted', 'sit', 'run'] },
  ],
  kaiju: [
    { id: 'rampage', scene: 'A monster wades into the city; the new defence stops it.', blocking: 'The kaiju is a giant creature (a critter or blob at scale 6 or more, never an astronaut or alien), stomping between towers; ordinary people run as a crowd swarm; one ordinary person walks out and stops it with one gesture.', needs: ['stomp', 'swarm'] },
  ],
  unboxing: [
    { id: 'reveal', scene: 'A breathless unboxing of something very small.', blocking: 'Hands lift the lid slowly, layers of packing fly out, and the host and their friend lean in over one tiny part.', needs: ['open'] },
  ],
  'safety-brief': [
    { id: 'demo', scene: 'An in-flight safety demonstration of the change.', blocking: 'Crew in the aisle point in sync to the exits; one demonstrates the old failure and drops; the passengers do not look up.', needs: ['fall'] },
  ],
  proclamation: [
    { id: 'balcony', scene: 'The proclamation from the balcony, to a packed square.', blocking: 'Townhall set. The square fills with a quiet, still crowd swarm facing the building (no dancing). Doors open; the herald steps out on the balcony ("at": [0, 3.4, -6.4]) in a sash, unrolls a scroll and reads; the crowd hushes, then a single cheer, then the whole square roars on the last line. Shoot up at the balcony from the crowd and down over the herald.', needs: ['townhall', 'swarm', 'scroll'] },
    { id: 'town-crier', scene: 'A town crier announces the change in the square.', blocking: 'The crier rings a bell, unrolls a scroll and reads; passers-by stop, listen and gather; one asks a question and the crier answers from the scroll.', needs: ['walk', 'scroll'] },
  ],
  bard: [
    { id: 'tavern-poem', scene: 'A bard recites the change as a rhymed poem in a tavern (spoken verse, no singing; call it a poem).', blocking: 'The bard walks table to table declaiming couplets; drinkers chant the refrain line back; one drinker falls asleep and topples off the bench on the last line.', needs: ['walk', 'topple'] },
  ],
  'origin-story': [
    { id: 'studio-interview', scene: 'A local hero in a cheap superhero suit is interviewed on the evening news.', blocking: 'Newsroom set. The anchor sits at the desk; the hero (kind hero: a homemade cape, mask and an emblem sewn on slightly wrong) sits opposite, very serious, and demonstrates the new power with a pose; the anchor keeps a straight face. Lower third names the hero.', needs: ['newsroom', 'sit'] },
    { id: 'first-flight', scene: 'A nobody discovers the new power, and changes into the costume.', blocking: 'An ordinary person (a nerd) trips, discovers they can do the impossible, ducks behind a door and changes (looks + change) into a homemade hero suit, then strides out.', needs: ['stride'] },
  ],
  'spy-brief': [
    { id: 'gadget-lab', scene: 'The quartermaster demonstrates the gadget.', blocking: 'Q walks the agent past test benches; one gadget explodes behind them; the agent pockets the plain one.', needs: ['walk'] },
  ],
  snooker: [
    { id: 'long-pot', scene: 'A long pot, called in whispers.', blocking: 'The player walks round the table, lines up, and the ball rolls the length of the table; the crowd holds, then claps.', needs: ['walk', 'roll'] },
  ],
  darts: [
    { id: 'nine-darter', scene: 'A nine-dart finish on the last dart.', blocking: 'A pub darts match: the board on the wall, the thrower steps to the oche, throws, and turns away before it lands; the caller shouts the score; the crowd swarm erupts.', needs: ['swarm', 'dartboard'] },
  ],
  judges: [
    { id: 'bench', scene: 'A panel of judges hears a case in court.', blocking: 'Three judges sit at the bench; counsel paces and argues; the judges confer, heads together; the senior judge bangs the gavel and the room stands.', needs: ['sit', 'courtroom'] },
  ],
  runway: [
    { id: 'walk-off', scene: 'Two models walk off on a runway.', blocking: 'Models stride the runway; one stumbles; the other turns at the end with a pose; the photographer crowd flashes.', needs: ['stride'] },
  ],
  'true-crime': [
    { id: 'reconstruction', scene: 'A grim reconstruction of a very small crime.', blocking: 'An actor walks the route of the bug in slow motion; the narrator and an interviewed witness disagree on the details.', needs: ['walk'] },
  ],
  'half-time': [
    { id: 'team-talk', scene: 'A half-time team talk in the dressing room.', blocking: 'The players sit in their team kit; the manager paces, kicks a bucket, draws on the board; the team rises and runs out onto the pitch on the last line.', needs: ['run', 'sit'] },
  ],
  'rpg-quest': [
    { id: 'party', scene: 'An adventuring party meets a quest-giver.', blocking: 'The party walks into the village; the quest-giver gives a quest that is the diff; the party argues, then marches off in single file.', needs: ['march'] },
  ],
  'adventure-book': [
    { id: 'choose', scene: 'A choose-your-own-adventure page at the fork.', blocking: 'The hero walks to a fork, tries the old path and falls in a pit, then the scene rewinds and they take the new path.', needs: ['walk', 'fall'] },
  ],
  'wine-tasting': [
    { id: 'blind', scene: 'A blind tasting where the cheap one wins.', blocking: 'Tasters swirl, sniff and spit; the snob slumps when the cheap glass is revealed as the winner.', needs: ['slump'] },
  ],
  'garden-show': [
    { id: 'prize-veg', scene: 'Judging day for prize vegetables.', blocking: 'Growers stand beside their entries; the judge walks the row, crouches and leans in close to inspect each plant, measures with a tape and sniffs a bloom; the giant entry topples off its table.', needs: ['walk', 'lean-in', 'topple'] },
  ],
  makeover: [
    { id: 'chair', scene: 'A makeover: a tired person in the make-up chair.', blocking: 'The subject sits in the make-up chair (a mirror ringed with bulbs); the stylists circle, brushing and spraying; the chair spins round to the mirror for the reveal and the subject gasps at themself.', needs: ['sit', 'spin'] },
  ],
  'breaking-news': [
    { id: 'live-cross', scene: 'A news anchor at a studio desk crosses live to a reporter at the scene.', blocking: 'Open on the anchor behind the desk, framed like a broadcast; cut to the reporter, who walks and talks past the scene; things go wrong behind them; the anchor keeps a straight face.', needs: ['walk'] },
  ],
  'red-string': [
    { id: 'conspiracy', scene: 'A conspiracy wall that is, in fact, correct.', blocking: 'In colour, at night, under one hanging lamp: a conspiracy-board crammed with photos, notes and red string. The theorist is manic (manic, with until): wide-eyed, sweating, jabbing pins, words tumbling out, running from pin to pin and stretching new string; the friend backs away slowly, then realises the theorist is right.', needs: ['manic', 'conspiracy-board'] },
  ],
  arcade: [
    { id: 'high-score', scene: 'A high-score attempt at an arcade cabinet.', blocking: 'A crowd gathers behind a player; the score climbs; the player jumps on the last level and the crowd cheers.', needs: ['jump', 'crowd'] },
  ],
  mockumentary: [
    { id: 'office-day', scene: 'A day in the office with a camera crew.', blocking: 'People cross the floor at desks; one character gives a talking head; another walks into the back of the shot doing the opposite of what they said.', needs: ['walk'] },
  ],
  keynote: [
    { id: 'one-more-thing', scene: 'A keynote with one more thing.', blocking: 'The presenter strides the stage; the audience swarm leans in; a giant prop rises from the floor and the crowd erupts.', needs: ['stride', 'swarm'] },
  ],
  'perp-walk': [
    { id: 'press-gauntlet', scene: 'The old code is walked past the press, one perp at a time.', blocking: 'Street at night. A line of prisoners (kind prisoner, cuffed, heads down) is led one by one by officers from the station door to a van between two banks of press with flashing phones. The camera tracks slowly sideways along the line of perps (move track or lead) so each face is seen in turn; flashes pop as each passes; the last one looks up into the lens.', needs: ['walk', 'phone-flash', 'prisoner'] },
  ],
  'house-flip': [
    { id: 'demo-day', scene: 'A house flip: the hosts show a couple round the house they want to buy.', blocking: 'The agent leads the couple through the front door into the home; the host swings at a wall; the wall falls; the co-host points out it held the roof up while the couple look at each other.', needs: ['topple', 'home'] },
  ],
  interrogation: [
    { id: 'good-cop', scene: 'Good cop, bad cop, against a calm suspect.', blocking: 'The suspect stays seated at the table throughout; one officer sits across and offers a drink, the other paces behind the suspect and slams the table; the suspect answers only facts.', needs: ['walk', 'sit'] },
  ],
  fancam: [
    { id: 'stage-cam', scene: 'Shaky phone footage from the crowd at a gig, locked on one performer.', blocking: 'Shot handheld (hand 0.6) over the heads of a swarm crowd holding up phones; a band plays under coloured stage lights; the camera ignores the singer and stays on the one at the back doing the real work; the fans scream when they step forward.', needs: ['swarm', 'spotlight'] },
  ],
  catwalk: [
    { id: 'season-show', scene: 'A fashion show where the plain outfit steals it.', blocking: 'Each model strides the full length of the runway, poses at the end and turns back, while the audience sit along both sides; the last one is plain and gets the applause.', needs: ['stride', 'swarm'] },
  ],
  'finger-guns': [
    { id: 'sales-floor', scene: 'An overconfident salesperson on the sales floor, all swagger.', blocking: 'They slide between desks and fire the finger-guns gesture into dramatic close-ups on their best lines (a stage direction: never say it); trip on a cable; get up and do it again.', needs: ['fall', 'desk'] },
  ],
  circus: [
    { id: 'high-wire', scene: 'A high-wire act with a new safety net.', blocking: 'Inside the big top: the ringmaster announces; a clown in face paint juggles in the ring below; the walker steps out on the high wire, wobbles, falls into the net and bounces; the crowd swarm cheers.', needs: ['fall', 'swarm'] },
  ],
  'theme-park': [
    { id: 'queue', scene: 'The queue for a ride that has a new fast lane.', blocking: 'A crowd snakes in a queue; one family walks through the new lane; the queue turns as one to watch.', needs: ['crowd', 'walk'] },
  ],
  'weather-front': [
    { id: 'storm-chasers', scene: 'Storm chasers reporting from a field.', blocking: 'Two chasers run to a better spot; the wind knocks one down; the other keeps talking.', needs: ['run', 'fall'] },
  ],
  'planetary-defence': [
    { id: 'intercept', scene: 'An asteroid intercept, at planet scale.', blocking: 'Space set, no people: the planet fills the bottom of frame, the asteroid tumbles in; a ring of defence satellites (dishes) turns to face it; a single bright beam fires; the asteroid splits and the pieces miss. A slow push in, then a wide hold. Narration only (a calm controller voice-over).', needs: ['space'] },
  ],
  roofing: [
    { id: 'leak', scene: 'Two roofers lay new tiles while they talk.', blocking: 'Rooftop set, a sky behind, never a flat tan background. The roofers kneel on the roof laying tiles row by row (lay-tile with a tile held, until the scene ends) and hammering them in (hammer); they keep working the whole time and only look up to make a point; a stack of tiles beside them shrinks; the client calls up from the ladder.', needs: ['lay-tile', 'hammer'] },
  ],
  'shop-encounter': [
    { id: 'small-talk', scene: 'An awkward chat with a shop assistant.', blocking: 'The customer tries to leave three times; the assistant follows them round the aisles with one more thing.', needs: ['walk'] },
  ],
  petrol: [
    { id: 'pump-mixup', scene: 'Filling up at the petrol station: the wrong fuel, nearly.', blocking: 'Forecourt set. Open on the car driving in and pulling up at the pump (the car moves; the driver is seated inside it, hidden until they get out, never floating). The driver gets out at the door, walks to the pump, takes the nozzle (hold nozzle) and fills the car (pour); the attendant runs out from the kiosk waving; the driver swaps nozzles just in time and they both breathe out.', needs: ['run', 'nozzle'] },
  ],
  'brushing-teeth': [
    { id: 'routine', scene: 'One flatmate brushes their teeth at the mirror while the other leans in the doorway and explains the change.', blocking: 'The brusher keeps brushing with a real toothbrush, nodding, spitting and pointing with it; the talker paces the doorway. The brusher answers only with foam and gestures until the last line.', needs: ['toothbrush', 'mirror', 'walk'] },
  ],
  'wes-symmetry': [
    { id: 'tableau', scene: 'A symmetrical tableau.', blocking: 'Characters walk in from both sides to marks, turn 90 degrees at once, and deliver flat facts.', needs: ['walk'] },
  ],
  'cold-war-bunker': [
    { id: 'red-phone', scene: 'The red phone rings in the bunker.', blocking: 'Operators turn as one; the officer walks to the phone; lights dim; one lever is pulled.', needs: ['walk'] },
  ],
  'silent-slapstick': [
    { id: 'ladder', scene: 'A slapstick routine with a plank and a ladder.', blocking: 'A worker carries a plank and swings it into everyone; a second worker ducks twice and is hit on the third.', needs: ['carry', 'fall'] },
  ],
  'heist-montage': [
    { id: 'recruit', scene: 'Recruiting the crew one by one.', blocking: 'The planner walks into four places in quick cuts; each specialist walks out after them, pulling on a balaclava, until the crew strides together in black. The score is a pressing heist cue.', needs: ['stride'] },
  ],
  'sci-fi-anthology': [
    { id: 'uncanny', scene: 'A normal room where one thing is wrong.', blocking: 'A character walks in, sees the prop float, does a double-take, and walks out backwards.', needs: ['double-take', 'walk'] },
  ],
  'food-network': [
    { id: 'plating', scene: 'A TV cookery show: a chef chops, sizzles and plates, and the presenter narrates to camera.', blocking: 'Ingredients, a chopping board, a knife and a hot pan on the counter; the chef chops, tosses the pan, then places one tiny item with tweezers; a second chef leans in; the presenter whispers. A channel logo sits in a corner of the frame.', needs: ['lean-in', 'kitchen'] },
  ],
  'disaster-briefing': [
    { id: 'pileup', scene: 'A pile-up that grows while the briefing stays calm.', blocking: 'A swarm of items grows exponentially behind the officials; a calm official keeps briefing; the fix drains it.', needs: ['swarm'] },
  ],
  'archival-newsreel': [
    { id: 'factory', scene: 'A 1950s newsreel of a factory floor.', blocking: 'Workers march in step; a foreman points; the new machine whirs and the workers cheer.', needs: ['march'] },
  ],
  'detective-reconstruct': [
    { id: 'replay', scene: 'The detective replays the crime with the suspects watching.', blocking: 'An actor walks the old route and falls; the scene rewinds; they walk the new route and get through.', needs: ['walk', 'fall'] },
  ],
  'wildlife-expedition': [
    { id: 'hide', scene: 'A field team in a hide watching a rare creature.', blocking: 'Two researchers crawl into position; the creature walks out; one sneezes; it bolts.', needs: ['sneak', 'run'] },
  ],

  // ---- new scenes ----
  'cattle-drive': [
    { id: 'drive', scene: 'Ranchers drive a herd to new pasture.', blocking: 'A swarm herd streams across the plain; two ranchers ride the flanks shouting; one stray goes the old way and has to be chased back.', needs: ['swarm', 'run'] },
    { id: 'stampede', scene: 'A stampede that the new fence turns.', blocking: 'Thunder; the herd swarm bolts; a rancher drags a fence across the old gap and the herd turns.', needs: ['swarm', 'carry'] },
  ],
  battle: [
    { id: 'charge', scene: 'Two armies face off; the commander changes the plan mid-charge.', blocking: 'Swarm armies on both sides; the commanders shout across the field; one army charges, the other side opens a new flank; banners topple.', needs: ['swarm', 'run'] },
    { id: 'parley', scene: 'A parley between two commanders in front of their armies.', blocking: 'The commanders ride out to the middle and argue; each army swarm cheers its own side; one commander storms back.', needs: ['swarm', 'walk'] },
    { id: 'siege', scene: 'A siege where the gate is the old path.', blocking: 'The army batters the gate; a lone scout walks round the side through the new door; the defenders do a double-take.', needs: ['swarm', 'double-take'] },
  ],
  abduction: [
    { id: 'tractor-beam', scene: 'Aliens abduct a farmer at night.', blocking: 'A ufo hovers over the ranch; the farmer walks out in a dressing gown; the beam lifts them (rise); the cows look up; the aliens drop them back with the wrong cow.', needs: ['ufo', 'rise'] },
    { id: 'probe-briefing', scene: 'Two aliens argue about what to collect.', blocking: 'Inside the craft two aliens circle a captured cow; one points at the manual; they beam it down and take the farmer instead.', needs: ['ufo', 'walk'] },
  ],
  eureka: [
    { id: 'discovery', scene: 'A groundbreaking discovery at 3 am.', blocking: 'A scientist runs between benches; the collider glows; they shout "it works"; their colleague walks in with coffee, unimpressed.', needs: ['run'] },
    { id: 'press-conference', scene: 'The discovery announced to a room of reporters.', blocking: 'The scientists walk to the lectern; a reporter swarm leans in; one reporter asks the only question that matters.', needs: ['walk', 'crowd'] },
  ],
  bmx: [
    { id: 'wipeout', scene: 'Extreme sports: a BMX run on the half-pipe, called by two commentators.', blocking: 'Skatepark set. The rider (helmet or cap, pads, a bmx prop as "bike") runs the half-pipe with the pipe action: airs at each lip, a spin trick the crowd erupts for, then a wipeout: thrown off at the lip, ragdoll tumble down the wall, a bounce, a slide, and lying spread out on the flat while the bike skids away. Two commentators on the deck call it; the rider sits up and gives a thumbs-up on the last line.', needs: ['pipe', 'bmx', 'skatepark'] },
    { id: 'best-trick', scene: 'Best-trick contest: two riders, one pipe.', blocking: 'Skatepark set. Two riders take turns with the pipe action; the first lands a clean spin; the second tries bigger air and wipes out; the judges on the deck hold up scores.', needs: ['pipe', 'bmx'] },
  ],
  'small-town-soap': [
    { id: 'diner-confession', scene: 'A small-town soap: a confession over coffee and pie in the diner at dusk.', blocking: 'Diner set. Slow, deliberate, strange: the waitress pours coffee too slowly (pour); a sheriff and a stranger in a booth stare at each other far too long; the jukebox plays; a slow push in on the stranger, who says the plain fact as if it were a dark secret; a cut to the red curtains, where someone dances alone, slowly. Melodramatic organ-and-synth score, long pauses.', needs: ['diner', 'pour', 'sit'] },
    { id: 'curtain-room', scene: 'The soap\'s dream sequence in the curtained back room.', blocking: 'Diner set at the curtains. One figure stands perfectly still and speaks the change backwards-sounding and slow; another dances in a slow circle; the camera does not move; then a hard cut back to the booth and someone wakes with a start.', needs: ['diner', 'dance', 'startled'] },
  ],
  'angry-mob': [
    { id: 'torches', scene: 'An angry mob at the town hall demands the old way back.', blocking: 'Townhall set at night. A villager mob swarm with torches and pitchforks marches across the square (march), stopping short of the stairs and leaving the centre aisle clear. Cast {"id":"official","kind":"person","detail":"hero","accessories":["sash"],"mark":"foyer","face":0} behind the closed doors. Hold one full shot from the square on the steps through both actions: {"who":"door","do":"open","at":2,"for":0.9}, {"who":"official","do":"walk","at":2.6,"to":"steps","for":2.4}. Shift both cues together to fit dialogue. Only after the official reaches the landing, cut closer for a calm explanation with one fact. The mob lowers its pitchforks, mutters, and shuffles home.', needs: ['townhall', 'swarm', 'march', 'walk'] },
  ],
  'move-in': [
    { id: 'removal-van', scene: 'Move-in day: the van arrives.', blocking: 'Home or dorm exterior. A van reverses in and stops; its back doors open on a load of boxes, a sofa and a lamp. Movers (kind mover) carry boxes (carry) past the camera; a tracking shot (move lead) follows the new tenant walking in through the front door with the movers behind.', needs: ['carry', 'van'] },
    { id: 'roommates', scene: 'Move-in day: two roommates meet and argue over the room.', blocking: 'Parents carry boxes in; the two roommates (a nerd and a jock) claim the same bed, then the same shelf; one solves it with a fact.', needs: ['carry'] },
  ],
  birthday: [
    { id: 'present', scene: 'Someone opens a birthday present that is not what they wanted.', blocking: 'The family gathers; the birthday person shakes the box, opens it slowly, and the lid lifts with a glow; their face drops, then lifts on the twist.', needs: ['present', 'open'] },
  ],
  neighbour: [
    { id: 'cup-of-tea', scene: 'An unwelcome neighbour lets themselves in for a cup of tea.', blocking: 'The door opens on its own; the neighbour walks straight to the kettle; the host follows them round the kitchen; the neighbour sits on the sofa and puts their feet up.', needs: ['walk', 'sit'] },
  ],
  'dive-bar': [
    { id: 'awkward', scene: 'An awkward conversation at a dive bar.', blocking: 'Two people on stools, a gap between them; one slides along; the bartender leans in to listen; a pool ball rolls off the table at the worst moment.', needs: ['slide', 'lean-in'] },
  ],
  'last-score': [
    { id: 'recruitment', scene: 'An old veteran is pulled out of retirement for one last score.', blocking: 'Open on the job (the change) before anything else, so the one-last-score joke frames it and does not replace it. The crew bursts through the front door of the veteran\'s house; the veteran, in an armchair, does not turn round; they argue; the veteran stands slowly, finishes the drink and walks out first. Everyone is a person: no robots in a heist crew.', needs: ['walk', 'stand'] },
    { id: 'the-job', scene: 'The veteran\'s last job, done the old way and the new way.', blocking: 'The veteran sneaks through the vault the long way; the young crew walk in through the new door; the veteran double-takes.', needs: ['sneak', 'double-take'] },
  ],
  'staff-meal': [
    { id: 'helping-themselves', scene: 'A fast-food worker helps themselves to the produce.', blocking: 'The worker sneaks along the pass taking fries; the manager walks in; the worker freezes mid-bite; the manager takes one too.', needs: ['sneak', 'walk'] },
  ],
  breakdown: [
    { id: 'hard-shoulder', scene: 'A car breaks down on the highway.', blocking: 'Smoke pours from the bonnet; the driver walks round it, kicks a tyre; a passenger reads the manual aloud; a truck thunders past.', needs: ['walk', 'smoke'] },
  ],
  urbex: [
    { id: 'explorers', scene: 'Urban explorers creep through an abandoned factory.', blocking: 'Two explorers sneak between pillars with torches; something falls; they run; it was a pigeon.', needs: ['sneak', 'run'] },
  ],
  golf: [
    // Every golf shot is a real one: driver off a tee with a full two-handed swing (golf-swing), the ball flying on an `arc`. It either drops for a hole in one, or misses and the golfer walks to the green to putt it in.
    { id: 'the-open', scene: 'The final hole at a big tournament, called by two hushed commentators.', blocking: 'The player walks to the ball, lines up and chips; the ball rolls to the cup; the gallery crowd erupts.', needs: ['walk', 'crowd'] },
    { id: 'bunker', scene: 'A golfer stuck in a bunker, again and again.', blocking: 'Three swings, each sending sand everywhere (escalation); the caddie walks over and hands them the new club; one golf-swing and it lands; a putt finishes it.', needs: ['walk', 'golf-swing', 'putt'] },
    { id: 'driving-range', scene: 'A driving range with a million balls.', blocking: 'A swarm of golf balls fills the range; two golfers argue about technique; the cart driver walks into the line of fire.', needs: ['swarm', 'walk'] },
    { id: 'caddie', scene: 'A caddie who knows better.', blocking: 'The golfer reaches for the wrong club; the caddie hands them the right one; the golfer ignores them, tees up, golf-swings, and the ball arcs onto the green and drops: a hole in one.', needs: ['walk', 'golf-swing'] },
  ],
  trucker: [
    { id: 'lost', scene: 'A trucker gets lost on the highway at night.', blocking: 'The truck rolls past the same sign twice; the trucker climbs down, turns the map round; a hitch-hiker walks up with directions.', needs: ['truck', 'walk'] },
    { id: 'convoy', scene: 'A convoy follows the lead truck off the wrong exit.', blocking: 'Trucks file off the highway one by one; the lead trucker realises and radios; they all turn round.', needs: ['truck', 'drive'] },
  ],
};
