# Challenge source kit (not served)

Everything in this folder is challenge source: Dockerfiles, solver scripts, writeups,
setup notes and the nginx/docker-compose setup for running the workshop on a LAN.

It used to live in `public/workshop/`, where Next.js served all of it to anyone,
including files containing flags. Only the participant-facing files are copied into
`public/workshop/` now. If you change a challenge here, copy the participant files
(the ones in each challenge's `public/` folder, or the files linked from
`lib/challenge-files.ts`) into `public/workshop/` again. Never put solutions,
Dockerfiles with flags or writeups under `public/`.
