import { createApp } from '../src/app.js';

const atender = createApp(process.env);
export default (req, res) => atender(req, res, req.query.ruta);
