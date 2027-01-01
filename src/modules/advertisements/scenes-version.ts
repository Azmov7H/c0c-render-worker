/**
 * The scenes render half lives in two repositories: the API plans a scenes project, and this worker
 * draws it. The code that draws it cannot be imported from the API here (that repository is
 * private and this one is public, so a package would need a token this workflow does not have), so
 * it is committed in both places.
 *
 * Two copies of one rule is exactly what caused the two render regressions in December: the
 * composition hash learned about videoStyle in one repository and not the other, and every render
 * queued after that failed with COMPOSITION_CHANGED. So the copies are pinned to one version: a
 * digest over the scenes files, in a fixed order. `tests/scenes-version.test.ts` recomputes the
 * digest from the files on disk and fails when it does not match this constant, which means an
 * edit to either copy without a matching bump cannot pass that repository's own CI.
 *
 * When you change any file in SCENES_ENGINE_FILES, run the test, take the digest it prints for the
 * other repository, and bump the constant in both.
 */

/**
 * Every version this engine has shipped, newest first.
 *
 * The version was a bare constant and so was the one it accepted before it, which meant the
 * "previous" the worker tolerates could be any string a person typed: a stale one would let a job
 * from a genuinely different engine draw a different video, and a wrong one would kill in-flight
 * renders that were fine. Keeping the history in one list makes the previous version the entry
 * that was actually the head before this release, and the digest test below pins the head to the
 * files on disk, so the list cannot silently drift from the engine it describes.
 *
 * A bump means adding the new digest at the top. Nothing is ever removed.
 */
export const SCENES_ENGINE_VERSION_HISTORY = [
    '216b9bec42c7835a', // the medium gate keeps its panels until a resolved picture carries the frame
    'd5c1d592228ed1a5', // a sentence that names a thing keeps its drawing
    'f58d558fc19624e3', // the gate trades a panel only for a photograph the search actually resolved
    '8f506e525dd0ccca', // the page is not ready until the pictures behind it are decoded
    'ee864a75ae9cd2cd', // a credit carries its own ground and a drawn panel carries its own name
    '98d2039d6ea3afb4', // the gate never trades a drawing for a hole: a scene with no picture and no words keeps it
    '2987799d70330bc4', // a scene's content is on its own first frame; only emphasis waits for the cue
    'a0cd72b16d2b1d1f', // the gate searches a missing query again with a plainer phrase
    'f04d4658bc1ada23', // the gate says which pictures it scored, so a verdict is a fact and not a log line
    '31774f60155c89f2', // a band with nothing in it draws nothing, and a credit goes with its picture
    '17f7aee0fa3b39e3', // the gate judges the query, and the ground is never a photograph
    '0ec2431c1f6679b7', // every hit is scored, not the first: a query stops dying on one unlucky result
    '12f6a326017a7e1b', // the resolver writes down the questions, and the ones nobody asked
    'a9f379625e2071da', // the accent clears its target on the lifted ground
    '541dd01deca88faa', // a mark is clamped to the scene it lives in
    '667b12b692cf2c98', // a ground the render can see: no palette ground under the black-frame floor
    'f5b8dd26ca400155', // the bar a photograph clears follows the provider's own record, not the richer one's
    '61fc8aeacc01d4e1', // a provider that is not there is not a provider out of allowance: the second one is asked
    '7cf3b215c00df7b3', // a drawing ends with its own sentence, and the gate's lines travel out of the chunks
    '4c86f5497c098845', // a scene leaves with the cut, never faded to a ghost while its sentence is on screen
    'c2313fcf5b80ffe5', // the photograph gate records a verdict for every picture it sees, skipped ones included
    'de797bab19c6575f', // a photograph is scored against its scene's sentence, and one that is a picture of something else is dropped
    '0ae4ec98cf13c373', // a shape's word is placed again while its scene is on screen, so it stays on its shape
    '4ecc5277ace9ce62', // a drawing part arrives whole and travels; it never fades up from the ground
    'bd9dc566c38c68e9', // the plan records the rules version that made it, so a film is judged by the rules it was made under
    'ea1c4e5db86d0a87', // the grade is asked of the photograph behind the words, not of the scene's kind
    '1bf42bb565da7936', // one fitter: growToUnion measures the marks, and a second one measuring the box fought it
    '31e1aa294cb9707b', // the caption's zone and the picture's foot are one number, and the document refuses to draw under the words
    '878b1074ac9a77b2', // the box measures its children, and a drawing fills the box it is given
    '2fde27758b18d628', // a component is fitted to the box it is given, and the box ends at the caption
    '77613a095e31de8c', // a refusal says what the platform did and not what the person should fix
    '24dab58e753b4424', // the search's own note: it compares the phrase with the library's caption, not the picture with the sentence
    '6e317db20732504f', // the search audit: what each candidate looked like and how it scored
    '0ab5992813b91c77', // the provider's own allowance travels with a rate-limited search
    'c461da125bb5ef09', // one search a scene, a spent allowance reported as itself, and Pexels behind it
    '1be0e0f744b828a6', // one cap for the kinetic row, read by the schema and the repair pass
    '443c3dc57755ac27', // a scene records the shot the composer chose for its sentence
    '21abedc564987c73', // a shape's word comes out of the drawing's region
    'ea6b4d63fcd69e93', // a shape's own label is part of the drawing's measured box
    '0859982a13b65ce8', // the caption strip is the height the caption actually takes
    'f0f99c8d5f06e791', // the caption strip is reserved even before its words arrive
    '5af055476dcbe94a', // the caption's strip is reserved wherever the caption sits
    'd5da13f7ea5af039', // a drawn scene keeps its caption out of the drawing
    '55784518b14c0b3a', // the picture is the ground, and the planet does not draw
    '41862a0b02a139d0', // the credit name goes in whole and the fitter decides
    'dd3a111585c8a26d', // the fitted credit keeps its regex inside the template
    'c1c34bd2a3b2b1f9', // the source line is one label, names its library, and fits the frame
    'd596163dd118275f', // the stage draws figure parts in the plan's frame
    '5b0d0cb57dda2fbf', // a figure part's transform is a list
    '42ef2b281917965b', // a scene holds until the next picture
    '76bd610bc62cca5f', // a drawn part and a number board land on their word
    'e12c6e58a564c7ca', // a quantity board draws the measure the plan names
    '572d1961559dcdd9', // a drawing builds part by part on its own words
    '41b08bb401b3fc4d', // the mark is kept unless a title is actually drawn
    'ca51fdf07ccd48e6', // a caption sentence stands on one line when the band takes it, and the last line is led before the cut
    'c4288e770af6fc58', // the count row itself runs in the film's direction, so the digits are read first
    'f3c6c8783c30419a', // the source line sits on the stage, in the corner, on its own dark chip
    '7baa45ac56fdc759', // the photograph's source line is drawn in the corner, small
    '5e513c275d902f51', // a drawing sits on the sentence's photograph, with its source in small type
    '9df2fcb4cb5b1dc3', // the drawing is a fill from zero, heavier, and its words are larger
    'e0c36cb9025d8efb', // a drawing reads in the language's own direction
    '63ca64910d95a84d', // the measuring pass cannot leave a scene on screen
    'cc29b90454f3fe48', // each diagram element carries its own label, placed under its own shape from the shape's box
    'aad53620d523c384', // the drawing is fitted to the stage above the caption band and the label hangs on the stage, above the band's fade, at the spec's 21px
    'f94d498a656492ac', // the diagram's label is set in frame pixels - 21px, weight 500, white at 0.92, 17:1 on the ground - and the drawing surface is recorded against the stage
    'ba03897415b3f2c3', // a diagram names itself on the frame: the rule that draws the shape emits its label
    '6b0ff14864912807', // the union measures the marks and allows a hairline slack; the drawing frame keeps the art's 3:1 aspect on the content centre
    '784d1f9f64177275', // the drawing frame keeps the art's 3:1 aspect on the content centre; drawn art measured against the safe area; the ground band unchanged
    'a6e0557cc45cf0a3', // the drawing frame keeps the art's 3:1 aspect on the content centre; the ground runs past the frame; drawn art measured against the safe area
    'b6bf32ebda4490ea', // the band finishes a clause across a kept cut; figure parts clamped into the frame
    'b436984b9117e4a4', // engine carried from bake
    'b1637db4c9ded5c3', // engine carried from bake
    '1bf4f8dd0b5ed478', // engine carried from bake
    'cfb55e08cecb05f2', // the union is measured after the fonts and logged; the rate divides by the measured narration
    '4b52ad7d2cfcae2d', // the union is measured from the dom and clamped inside the box; the rate divides
    '9d533d9d03c81554', // the union grows to 18% of frame area with a 35% width floor, and every scene passes
    'cc04d000dd5053ff', // the drawn content grows as one union to 40% of frame height
    'e3da4deb32ba8dc5', // a lone part is the subject and takes the frame; a figure beside a board is decoration
    '00824851a28d050b', // the board node is a white panel, the ink accent draws its ring and glyph
    'ba4ed662a2175ca4', // the ink accent is the lifted accent; a drawn card is white on white
    '80dc2f0e675301b2', // the drawn scene lays out in a 60% content box
    '1d5bd2f1509d574a', // a dark ground is neutral, never the channel's tint
    'a49eb39c81e7ac93', // the photograph is graded into the ground, not buried under it
    '523e79849a8f00ec', // no title, no chip: the watermark is the only static element
    'f571a25e5662a43b', // the head at the spec's scale, the caption baseline at 88%, the watermark fixed in the corner
    '6b32ae89e62ff19a', // the caption is sized to the ink band, centred, on a flat plate, and the credit is off the frame
    '675ce6e312a0b48c', // one neutral ground, the caption centred, the photograph graded into the ground
    'cdee2c2f1cd7b423', // a query is tried with its words and a variant before a scene gives up its photograph
    '36a5686643666df1', // every backdrop query's outcome is written down
    'b6ee9f5b66270628', // a query the photographer's words do not carry is tried word by word
    '7a6afcad1836e44a', // a search that answers nothing is asked once more
    '81ac14334a0a53c9', // figure geometry is clamped where a plan is validated
    '9f8b06f001750260', // figure geometry is clamped before a stored plan is validated
    '274e830301226a58', // one query per scene: a photograph under every scene, the drawing kept on it
    '42a5aa847e9c83d8', // a board prints the digits its scene's caption writes, not its own numerals
    '0b76d4238da6b811', // the unit is drawn as the caption draws it, and no photograph is used twice
    '68a5f8190bf13b71', // one photograph per scene: a repeated image query is given its own search
    '408615de349ee3c4', // the number row and its unit size from their own text, so a unit cannot overflow its box
    '0d962e4a5d142a13', // the number carries its own ground, and a scene draws at most one number board
    'b4bf4e7f45f3dfc5', // a board's cue finds the spoken number, and a cut may not take a board's number away
    '90d85f9c73d4ba42', // a cue follows the words that move, the unit sits inline, and the gate sees a word broken in two
    '29cd1a2700269485', // the gate measures the board it names, and a unit sizes itself to its slot instead of breaking
    'f3b6e44dbd8d15ac', // the title scales with the frame, and a card's unit is read against the sentence's own units
    '994c5c757e8ae1f8', // a board proves on the rendered frame that its number and its unit have ink, and a number scene begins at its cue
    'b12dfb7d3f2d5bfa', // a board arrives with its number, on its cue, and leaves with its scene
    'da61794d43c4c9a6', // a quantity board shows its unit with its number, and the unit never breaks mid-word
    'a325277d348928ce', // the number rule runs once, where a plan is finalised, after the retime and the merges
    'a4644ab73022ee15', // a plan that breaks the engine's own rules is refused, not drawn by another engine; a stored plan is repaired once on render
    '9f55272ec7c64113', // the number parse reads Arabic-Indic, multipliers and spoken fractions; only a proven conflict is dropped
    '6443ba72342fcaab', // a board whose number its scene never says is dropped; two stated numbers in one scene are allowed
    '0c4bbd4d6b71fcf5', // (superseded: refusing a second quantity board also refused a scene that states two numbers)
    'a644c1352646d60e', // a scene shows the number it speaks: a board whose value its caption never says is refused
    '347868c5a2e3e10a', // the title and the chip share one line at the top of the caption column
    'fcbd667bc8fde3e3', // (superseded: two stacked lines took 90px of the band)
    'bf581f73bf38525a', // (superseded: the chip was stacked above the title)
    'faaf8bc05febdbcf', // (superseded: the size was read before the constant that holds it)
    'b3718c76fd27e151', // the caption band scales with the frame instead of rounding, so a merge cannot differ by size
    '2cfff4c76c52000e', // a one-word last line joins the line before it when it fits at the band's own size
    'e6242d580905e79c', // the chrome has no ground band: the title and chip carry their own scrim, at the 64px margin
    '27edf9a9a8120d93', // no stage grid, the chip on the first scene only, and the caption line drawn whole
    '83e3c928746ec24c', // the chrome carries its own ground, like the caption
    '32e8db7e07dbdde1', // the credit leaves the pill's box, and the chrome shows on the first and last frames only
    '49e13ff5b7ceca1f', // the caption column sits against the right margin in an RTL document
    '658bdba5dad18dbe', // one right margin, the credit 40px up, the caption 22px above it, the fade opaque under the type
    'ea41dda0dd3e7b0d', // the fade multiplies the plate's own pixels, and the caption and credit are one column
    'eb75730c10c6f7dc', // the plate runs under the caption band, so the fade has something to fade into
    '1b3a02a018edd9ad', // the band is a fade in the caption's own element, the credit has its line, the square is gone
    'dc36ff9ac7b3144c', // the caption band is opaque: the worst pixel behind the type is the band
    'b73ee87b5ceb47f1', // the caption band carries its own ground, the accent tint is derived to a margin, 45px captions
    '2d8e6b90c9861184', // a photograph keeps its own contrast: one mild grade, no target luma, no drop
    '8bb97a72486cd887', // the grade keeps a contrast floor and drops a plate it cannot place, and a fallback is never cached
    '5d5cc79e75f7957d', // the plates are graded together, so a film with ten photographs still reaches its first frame
    'f2df2c0698085b79', // a plate is measured before the film is ready, so no frame carries the wrong grade
    '84c49b5f0f50bbf1', // a photograph is graded by its own brightness, and dropped when no grade fits
    '5c3fd8cd3119f44e', // the worker's schema learns the portrait relation and the wave part
    '5724e88d346485a7', // the two-panel scene emits valid script again
    '018fbe3ac4cfa4b5', // the portrait leaves ground under itself, and a panel scales what it holds
    'c4c7f14b193df1db', // the two panels fill the padded box, and the card's name is painted
    '4126edb97c1e90a0', // the two-panel arithmetic: card at 38% of the usable box, square
    '41fb1eaf4159275d', // a portrait card, a wave, and the two-panel composition rule
    'd4d785be480398a7', // a date is one marker on a line that fades to the left, not a made-up from-year
    '9c968ead1a2618bc', // the drawing's box does not clip: the ground reaches both edges
    '41bbc3ed51a96a11', // the drawing's box does not clip: the ground reaches both edges
    '00e6825c65bc5f9e', // the reference is one silhouette: head on shoulders, arms in the outline
    '68a0a51636c23480', // a person with arms, a band that reaches the edge, a soft horizon
    'eb6b4a9becf4ab9d', // the horizon is where two values meet, and the band runs past both edges
    'a7d23a2aa0b84a03', // the reference is a person: head, neck, shoulders, stance
    '9fe9a85df19b3b04', // a closer camera: the pair fills the band, the horizon at their feet
    '9695cb8309bc9cb5', // a mass becomes a volume and an edge, so the block is waist-high
    '8d7b963be7e17afd', // a weight is annotated, not measured, and the band runs off the frame
    '916eb051aecb78d5', // a scale draws the subject against a person, the number as annotation
    '42ff4a313c79d444', // the number is the board, and two objects stand in opposite thirds
    'a388b79ec8c8bccd', // no cube, no label line, a part at its own x, and a ground that recedes
    '9484811ffb5b0cf7', // a figure composes as a landscape band: horizon edge to edge, objects on it
    '36b741af106cf964', // a route's mark is a block on a sledge with a rope, not a rounded bar
    'd7c22b57248dd567', // the rounded panel goes: the drawing sits on the frame, off centre
    '8305c5237e25d557', // a route draws a path across the frame with the sentence's thing on it
    'a2fb1545d7b437fa', // a kinetic row's word cap is a constant the caller reads
    '33040772300b2ce2', // a pyramid is a part the schema knows, and the caption rule reads every row
    '8474721d6e309cf9', // a pyramid is a drawing the engine holds: courses, two faces and a plateau
    '3ffba296a5c24f5a', // a board that says the sentence wins, and the caption band stays quiet
    '9388d0c02f2ed1d7', // a date draws a clock and a block draws a cube: the words the film needed
    '1d3e6d1c9b7c02aa', // a photograph is matched on whole words, in Arabic as well as Latin
    'db2b078af572a41e', // a board's glyph is chosen by the word, not by a substring inside it
    '0ed5cc7136355116', // a figure's parts are drawn from the scene's first frame, motion lands on the cue
    '45d9fd07d9e04dc3', // a part's size follows the part count: 0.8 for one, 1/sqrt(n) for more
    'a9561c904b0b8f7d', // the part fills its plate: footprint 0.8, the limit the frame sets
    'e629605a05fd696e', // a part is drawn from the one footprint constant, at 0.62 rather than 0.45
    '8ff534984dea131f', // a caption word appears when the voice reaches it, not with its clause
    'f93259363f80b918', // a stated number appears at its value, never counting through numbers nobody said
    'a53954f6e8d657ff', // no scene counter on a film, a mark that repeats the title is not drawn, a channel moves its own accent
    'c8e17356793a38b9', // the figure frame's maxHeight line is gone; fitScene owns the budget
    'bbb3eaaf52006526', // a figure is drawn in the picture area, not a strip inside it
    '9bf0c6e2c17c3e0b', // figure coverage is the union of the parts, not their sum
    '94412926eb767ce5', // guard the optional cause glyph and fit the whole scene headline
    'f0ab77635544a673', // reserve room for the channel mark and term chip
    'da88e4b1e17150e9', // a plan that was never produced is named as that
    'c74c12f7c0c3ad0d', // the drawn scale follows the frame's shape, not its width alone
    '803e5c0b9daedbce', // the caption is drawn in a strip under the picture
    'ab2b08cc290b80fc', // the plate follows the plan's direction
    '80b1ed0ae28f0f4a', // board glyphs and moving elements
    'bea355210d45f775', // the six reviewer fixes
    '54000efd071e48a9', // board node gradient
    'fbba0f197c0e8ecb', // scenes preview autoplay
] as const;

/** The rules that choose what a scene draws, and the version every plan is stamped with. */
export const SCENES_RULES_FILES = ['scene-diagram-rules.ts', 'scene-draw-plan.ts'];

export const SCENES_RULES_VERSION = '37a33109f6b39baa';

export const SCENES_ENGINE_VERSION: string = SCENES_ENGINE_VERSION_HISTORY[0];



/** The files the digest covers, in the order it covers them. */
export const SCENES_ENGINE_FILES = [
    'identity.ts',
    'advertisement-limits.ts',
    'caption-lines.ts',
    'caption-fit.ts',
    'scene-numbers.ts',
    // The number reader and the medium gate are code the engine calls, so they are part of the pin:
    // a sweep that changed in one repository and not the other would otherwise pass the digest.
    'arabic-numbers.ts',
    'medium-gate.ts',
    'render-builder.ts',
    'scene-refusal.ts',
    'render-font-assets.ts',
    'scene-backdrops.ts',
    'scene-opening.ts',
    'scene-theme.ts',
    'scenes-engine-assets.ts',
    'scenes-engine.ts',
    'scenes.schema.ts',
    'world-outline.ts',
    'scene-layout.ts',
    'term-chip.ts',
] as const;

/**
 * A render job carries the scenes engine version the API queued it with. A worker whose copy of the
 * engine is a different version would draw a different video for the same plan, which is how the
 * newspaper filler and the empty notification survived a fix that had already merged. So the worker
 * refuses the job and says both versions: the person reading it at eleven at night is one of us.
 *
 * Absent means the job was queued before the field existed; it is drawn as before rather than
 * failed, because a guard that breaks in-flight renders is worse than the drift it prevents.
 */
/**
 * Any version but the head is refused.
 *
 * This used to accept one version back, to cover the minutes when the two repositories deploy apart.
 * That tolerance was the hole: a worker one version ahead of the API is exactly a film drawn
 * differently, which is the case this guard exists for, and it went through a green gate twice in one
 * day. The lag it was covering is fixed by deploying the API first and the worker second, so the
 * worker can never be the one ahead, and a mismatch is now always a real drift.
 */
export const scenesVersionMismatch = (jobScenesVersion?: string): string | null => {
    if (!jobScenesVersion) return null;
    if (jobScenesVersion === SCENES_ENGINE_VERSION) return null;
    return `This job was queued for scenes engine ${jobScenesVersion} and this worker draws ${SCENES_ENGINE_VERSION}. Bring the two repositories back into line, then queue the render again.`;
};
