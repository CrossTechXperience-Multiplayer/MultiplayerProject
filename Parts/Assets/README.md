# Assets (Meshy AI source art)

Source images generated with Meshy AI for the Lumora game. These are the originals; the game
uses cut-out / resized copies (made with `Parts/PlayerMovement/tools/cutout.py`).
Prompts: `Parts/PlayerMovement/meshy-prompts.md`.

## characters/
| File | What |
|---|---|
| `hero-2d-sprite.png` | The 2D chibi hero used in the game (source of `sprites/heroes*.png`). |
| `hero-concept-3d-render.png` | First 3D-style concept of the hero. |

## environment/anime/
| File | What | Use |
|---|---|---|
| `ground-topdown-3x2.png` | Stone garden floor with grass border, seen from straight above. | Ground for a 3:2 screen (3 m x 2 m). |
| `ground-topdown-16x9.png` | Same floor in 16:9. | Ground for a 16:9 screen. |
| `obstacle-cherry-tree-topdown.png` | Cherry tree crown from above. | Obstacle (cut out on white). |
| `sheet-cherry-tree-6-views.png` | Cherry tree: top, front, back, sides, 3/4. | Obstacle, any camera angle. |
| `sheet-stone-lantern-6-views.png` | Stone lantern: top, front, back, sides, 3/4. | Obstacle, any camera angle. |
| `sheet-red-bench-6-views.png` | Red bench, 6 views. | Side views don't match (they look like chairs): regenerate before use. |
| `park-background-angled.png` | Angled park scene with bridge and skyline. | Not for the top-down view; reference only. |

## balloons/
| File | What | Use |
|---|---|---|
| `balloon-float-sheet.png` | White balloon, 4 frames: normal, taller, normal, wider. | Floating loop; white so the game can tint it to any colour. |
| `balloon-pop-sheet.png` | White balloon, 6 frames: whole, squeezed, tear + flash, burst, shreds flying, scraps + knot falling. | Pop animation (~0.3 s), tinted to the balloon's colour. |
| `balloon-gold-pop-sheet.png` | Gold balloon, same 6 pop frames with sparkles. | Pop animation for the gold (3-point) balloon. |

## hazards/
| File | What | Use |
|---|---|---|
| `fire-rune-sheet.png` | Stone rune circle: dark, red warning, burning. | Fire rune states (cut into `sprites/hazards/rune-*.png`). |
| `fire-pillar-sheet.png` | Fire pillar: burst, tall, flicker, smoke. | Fire eruption (`fire-*.png`). |
| `stun-stars-sheet.png` | Ring of stars and flames, 4 frames. | Stun effect above a hit player (`stun-*.png`). |

## ui-and-props/
| File | What |
|---|---|
| `ui-frame-gold.png` | Navy and gold frame with diamond corners, for panels and cards. |
| `prop-lamp-post.png` | Lobby lamp post. |
| `prop-display-case-green.png`, `-cyan`, `-gold`, `-pink` | Lobby display cases with a star, in four colours. |

## presentation/
| File | What |
|---|---|
| `Lumora-Portal-to-the-Multiverse.pptx` | The pitch on the CrossTechXperience template (24 slides incl. the user journey map and the game and power brainstorm by Razia and Sofiia, speaker notes with timings). |

Not stored here: the 3D files (FBX / textured zips, 46-75 MB each). Keep those locally or use Git LFS.
