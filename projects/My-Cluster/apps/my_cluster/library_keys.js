'use strict';
/**
 * The public keys the catalog of the My Cluster library is signed with (ECDSA P-256, PEM), as
 * store_keys.js holds idv7lol's for idv7lol.com. A catalog signed by any one of them is taken
 * (store.js); the private keys are in no repository.
 *
 * One key (since 2026-12-06): the public half that the library itself carries as
 * library-key.pub.pem (https://github.com/Raslin777/Cluster-Github-Themes). Its private half is
 * a secret of that repository, given only to the step that signs the list. The app never takes
 * the library's catalog unsigned, nor signed by any other key.
 */
module.exports = [
  [
    '-----BEGIN PUBLIC KEY-----',
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEtSPs9HMHl8qB7aB9A2sgL5Q7W4nu',
    'F/EOXsDtvZz5lHHHI/IoDhZ7nvZb5vFL5kjgYrjoCwlgh4r/MZ0CoXuUSg==',
    '-----END PUBLIC KEY-----',
    '',
  ].join('\n'),
];
