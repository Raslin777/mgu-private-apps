# Licences and provenance

Original Adaptive Check application modules: MIT, Copyright 2026 Raslin777.

The bundled MGU App Kit runtime and build templates come from
`cauliflowermossgrape/idrive7-apps`, commit
`2c6cfdfaa6902f1b469c3784508fadae12b577eb`, under the MIT licence in
`LICENSES/MIT-app-kit.txt`. They carry their own notices; the builder's default
font remains the kit's original assets. `LICENSE-app-kit` is also shipped in the
package. The builder does not include the optional native GPU renderer.

The rules, thresholds and tables in `apps/adaptive_check/adaptive.js` and
`tables.js` are the author's own description of how the Adaptive driving mode
behaves, worked out by analysis of the owner's own car. They are numbers and
logic written for this app. No file of the car's software, no ISTA file, no BMW
schema, SDK, firmware or key is distributed.

The owner's uploaded SOME/IP schema was consulted locally to identify the
read-only subscriptions and their enumerations. ISTA's definitions were
consulted locally for the layout of the diagnostic reads.

The app sends only "read data by identifier" (service 22) requests, through the
app kit's read-only diagnostic link, which refuses every other service before
it leaves the head unit. The app contains no diagnostic session, coding,
actuator or write path.
