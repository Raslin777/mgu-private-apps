## Chicane Pro fix in 0.22.1

**Chicane Pro 3D now starts.** In 0.22.0 the car refused it with "effect did not compile" and the app went back to the theme before. Its shaders used a name that the cluster renderer keeps for itself. The name is changed. No other theme used it.

The theme itself is as described for 0.22.0: a live map and an assisted driving view on the BC button, and an M view with shift lights and tires in Sport. Choose **Settings → Nav map → Download** once to fill the map.

Every shader of every theme was compiled and linked with the compiler family the renderer uses, and the tests now check for reserved names. All 112 app tests and 23 tests of the theme passed. **This build has not been verified in a physical car.** Apply the theme in Park.
