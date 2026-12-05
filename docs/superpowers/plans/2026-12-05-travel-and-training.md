# Forever travel times and training stops

## Design

Use the planner's existing journey search for route selection and emitted instructions. A measured taxi duration belongs to a ticket with a specific direction and ordered set of stops. Keep fares, boarding, discovery, and walking separate. Use the existing time estimate when evidence is missing.

For a measured passenger loop, store dock arrival, departure, and cycle period. A through ride includes the dwell at intermediate stops. Without a recent observation, a random arrival waits half the cycle until departure, including any time waiting on board. A personal observation during the same uninterrupted Forever session can narrow the departure estimate. Clear observations across world or shard transitions. Retain estimates where a service cannot be identified.

Training is optional. Distinguish a profession's base skill goal from selecting its quests. Group routine class lessons at an appropriate trainer as the character levels. Provide actionable skill-up work and rank unlocks using sourced Forever data. Show missing coverage and uncertain material requirements explicitly. Route ordinary lessons as manual purchases. Use the current addon or player confirmation to establish progress.

## Review and verification

- Verify directed and through tickets independently, including perk and fare handling.
- Check an arrival on either side of a departure, an intermediate port, an expired observation, and the resulting route choice. Keep scheduler caches and emitted times consistent.
- Exercise selected and unselected training goals, both factions, class restrictions, profession caps and progress, trainer coverage and saved-guide options.
- Run the planner and addon suites, production build, and independent implementation review. Distinguish automated coverage from observations in a running game.

## Implemented and checked

The optimizer tries a regional route and a cross-zone route that also considers ready hand-ins. The travel tests cover the Feathermoon departure boundary, stale observations during a search, multi-stop routes, and directed tickets and fares. The addon and export tests cover spell observations and confirmed base skill and cap progress.

Training tests cover both factions, starter and full class trainers, profession checkpoints, books in bags, hostile vendors, primary slots, and unreachable goals. Firefox tested selecting, generating, saving and reopening a guide with training targets. The README links the data sources and tracks outstanding live-client observations.
