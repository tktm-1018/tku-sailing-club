#!/bin/bash
# build the wave viewer bundle and stage the viewer folder
set -e
D=/home/claude/waveview; R=/home/claude/tku-sailing-club; S=/home/claude/scratch/wave3d
cp $R/tools/wave-viewer/index.html $D/index.html
cp $S/wave3d.model.js $D/models/; cp $S/wave-foam.png $S/wave-water.png $S/wave-scan.jpg $D/media/ukiyoe/
cd /home/claude/tools && NODE_PATH=/home/claude/tools/node_modules npx esbuild $R/src/wave-viewer.js --bundle --minify --format=esm --outfile=$D/js/wave-viewer.min.js --log-level=warning
