# Licences and provenance

The DME Backup application modules are original work: MIT, Copyright 2026
Raslin777, except the third-party file named below.

`apps/dme_backup/qrcodegen.js` is Project Nayuki's QR Code generator library
(JavaScript, v1.5.0), MIT licensed, with one added line that makes it a module
of the app. Its copyright and licence notice is kept at the top of that file.

The phone page follows the same pattern as the owner's AI Terminal app (a web
page served by the head unit, a pairing code on the car screen, a token in a
request header). The code for it here is written for this app.

The bundled MGU App Kit runtime and build templates come from
`cauliflowermossgrape/idrive7-apps`, commit
`2c6cfdfaa6902f1b469c3784508fadae12b577eb`, under the MIT licence in
`LICENSES/MIT-app-kit.txt`. They carry their own notices; the builder's default
font remains the kit's original assets. `LICENSE-app-kit` is also shipped in
the package. The builder does not include the optional native GPU renderer.

BMW's `oap-sdk` is not included in this repository or in the package. The app
uses the one already on the head unit.

The addresses the app reads, the form of the read request, and the limits on
the size of an answer were worked out by reading the software of the owner's
own engine control unit, body controller and head unit. None of that software,
no BMW file, no flashing tool's file and no key is included. No IterioDev code
and no mgu-store code is used.

The app does not contain the control unit's contents. The backup it makes on a
car stays on that car's head unit until its owner downloads or deletes it.
