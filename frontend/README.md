# Zamzam desktop interface

React/TypeScript UI for the local Django backend, served inside Electron. See the [project guide](../README.md) for setup, build and validation commands.

`npm run build` compiles the interface. For the complete desktop app use `npm start` from the project root. Packaged requests stay on the runtime's loopback origin; hourly backup scheduling lives in Python, independently of which screen is open.
