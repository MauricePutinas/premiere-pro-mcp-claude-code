/**********************************************************************
 * Premiere MCP Bridge - ExtendScript host (loaded via <ScriptPath>)
 *
 * Runs INSIDE Adobe Premiere Pro 2025's ExtendScript engine.
 * IMPORTANT CONSTRAINTS (verified against PPro 25.x):
 *   - ExtendScript is ES3: var only, no let/const/arrow/template-literals,
 *     no trailing commas in object/array literals.
 *   - There is NO reliable native JSON -> we ship MCP_JSON (stringify) below.
 *     Input args arrive already as a native ES3 object literal (the panel
 *     embeds JSON.stringify(args) directly into the evalScript source), so we
 *     never need JSON.parse on this side.
 *   - app.project.activeSequence returns 0 (falsy) when no sequence is active.
 *   - app.project is invalid unless a project is open -> guard everything.
 *
 * Every public function returns a PLAIN object/array/primitive (never a live
 * DOM object) so MCP_JSON can serialize it. dispatch() wraps the result into
 * {ok:true,result:...} / {ok:false,error:...} and returns a JSON string, which
 * is the only thing evalScript can hand back across the bridge.
 *********************************************************************/

/* ----------------------------- MCP_JSON ----------------------------- */
/* Minimal, dependency-free JSON.stringify for ExtendScript (ES3). */
var MCP_JSON = (function () {
    function quote(s) {
        var out = '"';
        var i, c, code, hex;
        for (i = 0; i < s.length; i++) {
            c = s.charAt(i);
            code = s.charCodeAt(i);
            if (c === '"') { out += '\\"'; }
            else if (c === '\\') { out += '\\\\'; }
            else if (code === 8) { out += '\\b'; }
            else if (code === 12) { out += '\\f'; }
            else if (code === 10) { out += '\\n'; }
            else if (code === 13) { out += '\\r'; }
            else if (code === 9) { out += '\\t'; }
            else if (code < 32) {
                hex = code.toString(16);
                while (hex.length < 4) { hex = '0' + hex; }
                out += '\\u' + hex;
            } else { out += c; }
        }
        return out + '"';
    }
    function str(value) {
        if (value === null || value === undefined) { return 'null'; }
        var t = typeof value;
        if (t === 'number') { return isFinite(value) ? String(value) : 'null'; }
        if (t === 'boolean') { return value ? 'true' : 'false'; }
        if (t === 'string') { return quote(value); }
        if (t === 'object') {
            var i, parts, k, v;
            if (value instanceof Array) {
                parts = [];
                for (i = 0; i < value.length; i++) {
                    v = str(value[i]);
                    parts.push(v === undefined ? 'null' : v);
                }
                return '[' + parts.join(',') + ']';
            }
            parts = [];
            for (k in value) {
                if (value.hasOwnProperty(k)) {
                    v = str(value[k]);
                    if (v !== undefined) { parts.push(quote(String(k)) + ':' + v); }
                }
            }
            return '{' + parts.join(',') + '}';
        }
        return 'null';
    }
    return { stringify: str };
})();

/* ----------------------------- helpers ----------------------------- */
function mcpGuid() {
    var hex = '0123456789abcdef';
    var s = '';
    var i;
    for (i = 0; i < 32; i++) {
        s += hex.charAt(Math.floor(Math.random() * 16));
        if (i === 7 || i === 11 || i === 15 || i === 19) { s += '-'; }
    }
    return s;
}

function hasOpenProject() {
    try { return !!(app.projects && app.projects.numProjects > 0 && app.project); }
    catch (e) { return false; }
}

function requireProject() {
    if (!hasOpenProject()) {
        throw new Error('No project is open in Premiere. Open or create a project first.');
    }
    return app.project;
}

function activeSeqOrNull() {
    try {
        var a = app.project.activeSequence;
        return (a && a !== 0) ? a : null;
    } catch (e) { return null; }
}

function getSeqById(id) {
    var proj = requireProject();
    if (id) {
        var seqs = proj.sequences;
        var i;
        for (i = 0; i < seqs.numSequences; i++) {
            if (String(seqs[i].sequenceID) === String(id)) { return seqs[i]; }
        }
        throw new Error('Sequence not found for sequenceId=' + id);
    }
    var act = activeSeqOrNull();
    if (!act) { throw new Error('No active sequence. Open a sequence in Premiere or pass sequenceId.'); }
    return act;
}

function findBinByName(bin, name) {
    var kids = bin.children;
    var i;
    for (i = 0; i < kids.numItems; i++) {
        var it = kids[i];
        if (it.type === 2 && String(it.name) === String(name)) { return it; }
        if (it.type === 2) {
            var deeper = findBinByName(it, name);
            if (deeper) { return deeper; }
        }
    }
    return null;
}

function typeName(t) {
    if (t === 1) { return 'CLIP'; }
    if (t === 2) { return 'BIN'; }
    if (t === 3) { return 'ROOT'; }
    if (t === 4) { return 'FILE'; }
    return 'UNKNOWN(' + t + ')';
}

function safeMediaPath(item) {
    try { return item.getMediaPath(); } catch (e) { return null; }
}

function safePrefPath(which) {
    try {
        var v = (which === 'app') ? app.getAppPrefPath : app.getPProSystemPrefPath;
        if (typeof v === 'function') {
            return (which === 'app') ? app.getAppPrefPath() : app.getPProSystemPrefPath();
        }
        return v;
    } catch (e) { return null; }
}

function walkItems(bin, parentPath, out, includeMedia, limit) {
    var kids = bin.children;
    var i;
    for (i = 0; i < kids.numItems; i++) {
        if (out.length >= limit) { return; }
        var it = kids[i];
        var node = {
            name: String(it.name),
            type: typeName(it.type),
            nodeId: String(it.nodeId),
            parent: parentPath
        };
        try { node.isSequence = it.isSequence(); } catch (e) { node.isSequence = false; }
        if (includeMedia && it.type === 1) { node.mediaPath = safeMediaPath(it); }
        out.push(node);
        if (it.type === 2) {
            walkItems(it, parentPath ? (parentPath + '/' + it.name) : String(it.name), out, includeMedia, limit);
        }
    }
}

/* ---- auto-edit helpers (verified against PPro 25.5 live) ---- */
var TICKS_PER_SEC = 254016000000;
var DEFAULT_TITLE_MOGRT = 'C:\\Program Files\\Adobe\\Adobe Premiere Pro 2025\\Essential Graphics\\Basic Title.mogrt';

function secToTicks(sec) { return String(Math.round(Number(sec) * TICKS_PER_SEC)); }

function findLiveById(bin, nodeId) {
    var kids = bin.children, i;
    for (i = 0; i < kids.numItems; i++) {
        var it = kids[i];
        if (String(it.nodeId) === String(nodeId)) { return it; }
        if (it.type === 2) { var d = findLiveById(it, nodeId); if (d) { return d; } }
    }
    return null;
}

function findItemByMedia(bin, mediaPath, nameHint) {
    var kids = bin.children, i;
    var target = mediaPath ? String(mediaPath).toLowerCase().replace(/\//g, '\\') : null;
    for (i = 0; i < kids.numItems; i++) {
        var it = kids[i];
        if (it.type === 1) {
            var mp = null;
            try { mp = it.getMediaPath(); } catch (e) {}
            if (target && mp && String(mp).toLowerCase().replace(/\//g, '\\') === target) { return it; }
            if (nameHint && String(it.name).indexOf(nameHint) !== -1) { return it; }
        }
        if (it.type === 2) { var d = findItemByMedia(it, mediaPath, nameHint); if (d) { return d; } }
    }
    return null;
}

function importAndResolve(mediaPath) {
    var proj = requireProject();
    var existing = findItemByMedia(proj.rootItem, mediaPath, null);
    if (existing) { return existing; }
    proj.importFiles([String(mediaPath)], true, proj.rootItem, false);
    var base = String(mediaPath).replace(/^.*[\\\/]/, '').replace(/\.[^.]+$/, '');
    return findItemByMedia(proj.rootItem, mediaPath, base);
}

function requireActiveSeq() {
    var a = activeSeqOrNull();
    if (!a) { throw new Error('No active sequence. Create one (premiere_new_sequence) or open one first.'); }
    return a;
}

function findComponentByName(ti, names) {
    var i, j;
    for (i = 0; i < ti.components.numItems; i++) {
        var c = ti.components[i];
        for (j = 0; j < names.length; j++) { if (String(c.displayName) === names[j]) { return c; } }
    }
    return null;
}

function paramByNames(cp, names) {
    var i, k;
    for (i = 0; i < cp.properties.numItems; i++) {
        var dn = String(cp.properties[i].displayName);
        for (k = 0; k < names.length; k++) { if (dn === names[k]) { return cp.properties[i]; } }
    }
    return null;
}

/** Resolve a clip's animatable Motion/Opacity property by a simple key. */
function resolveAnimProp(clip, prop) {
    prop = String(prop).toLowerCase();
    if (prop === 'opacity') {
        var o = findComponentByName(clip, ['Opacity', 'Deckkraft']);
        return o ? o.properties[0] : null; // properties[0] = opacity value
    }
    var m = findComponentByName(clip, ['Motion', 'Bewegung']);
    if (!m) { return null; }
    if (prop === 'scale') { return paramByNames(m, ['Scale', 'Skalieren', 'Skalierung']); }
    if (prop === 'rotation') { return paramByNames(m, ['Rotation', 'Drehung']); }
    if (prop === 'position') { return paramByNames(m, ['Position']); }
    return null;
}

function clipAt(vt, index) {
    var c = vt.clips[index];
    if (!c) { throw new Error('No clip at index ' + index + ' on that track.'); }
    return c;
}

/* ----------------------------- the API ----------------------------- */
var _PPRO_MCP = {
    version: '1.2.0',

    getCapabilities: function () {
        var names = [];
        var k;
        for (k in this) {
            if (this.hasOwnProperty(k) && typeof this[k] === 'function' && k !== 'dispatch' && k !== 'runRaw') {
                names.push(k);
            }
        }
        return {
            hostVersion: this.version,
            appVersion: app.version,
            appBuild: app.build,
            functions: names,
            hasProject: hasOpenProject(),
            hasActiveSequence: activeSeqOrNull() !== null
        };
    },

    getAppInfo: function () {
        var info = {
            version: app.version,
            build: app.build,
            numProjects: 0,
            hasProject: false,
            hasActiveSequence: false
        };
        try { info.numProjects = app.projects ? app.projects.numProjects : 0; } catch (e) {}
        info.hasProject = info.numProjects > 0;
        info.hasActiveSequence = activeSeqOrNull() !== null;
        info.appPrefPath = safePrefPath('app');
        info.systemPrefPath = safePrefPath('system');
        return info;
    },

    getPreferences: function () {
        return {
            appVersion: app.version,
            appBuild: app.build,
            appPrefPath: safePrefPath('app'),
            systemPrefPath: safePrefPath('system')
        };
    },

    getProjectInfo: function () {
        var proj = requireProject();
        var act = activeSeqOrNull();
        return {
            name: String(proj.name),
            path: String(proj.path),
            documentID: String(proj.documentID),
            numSequences: proj.sequences.numSequences,
            rootItemCount: proj.rootItem.children.numItems,
            activeSequence: act ? { name: String(act.name), sequenceID: String(act.sequenceID) } : null
        };
    },

    openProject: function (args) {
        if (!args.path) { throw new Error('path is required'); }
        var p = String(args.path);
        /* openDocument(path, suppressConversionDialog, bypassLocateFileDialog, bypassWarningDialog, doNotAddToMRUList) */
        app.openDocument(p, true, true, true, false);
        return {
            opened: hasOpenProject(),
            name: hasOpenProject() ? String(app.project.name) : null,
            path: hasOpenProject() ? String(app.project.path) : null
        };
    },

    newProject: function (args) {
        if (!args.path) { throw new Error('path is required'); }
        var p = String(args.path);
        if (!/\.prproj$/i.test(p)) { p = p + '.prproj'; }
        var ok = app.newProject(p);
        return {
            created: ok === true,
            path: p,
            name: hasOpenProject() ? String(app.project.name) : null
        };
    },

    saveProject: function () {
        var proj = requireProject();
        proj.save();
        return { saved: true, path: String(proj.path) };
    },

    saveProjectAs: function (args) {
        var proj = requireProject();
        if (!args.path) { throw new Error('path is required'); }
        var p = String(args.path);
        if (!/\.prproj$/i.test(p)) { p = p + '.prproj'; }
        proj.saveAs(p);
        return { saved: true, path: p };
    },

    closeProject: function (args) {
        var proj = requireProject();
        var saveFirst = args.save === false ? 0 : 1;
        proj.closeDocument(saveFirst, 0);
        return { closed: true };
    },

    importFiles: function (args) {
        var proj = requireProject();
        var paths = args.paths;
        if (!(paths instanceof Array) || paths.length === 0) {
            throw new Error('paths[] (array of absolute file paths) is required');
        }
        var targetBin = proj.rootItem;
        if (args.binName) {
            var found = findBinByName(proj.rootItem, args.binName);
            if (found) { targetBin = found; }
        }
        var suppressUI = args.suppressUI === false ? false : true;
        var asStills = args.importAsNumberedStills === true;
        var ok = proj.importFiles(paths, suppressUI, targetBin, asStills);
        return {
            imported: ok === true,
            requested: paths.length,
            targetBin: String(targetBin.name),
            rootItemCount: proj.rootItem.children.numItems
        };
    },

    createBin: function (args) {
        var proj = requireProject();
        if (!args.name) { throw new Error('name is required'); }
        var parent = proj.rootItem;
        if (args.parentBinName) {
            var found = findBinByName(proj.rootItem, args.parentBinName);
            if (found) { parent = found; }
        }
        var bin = parent.createBin(String(args.name));
        return {
            created: !!bin && bin !== 0,
            name: String(args.name),
            parent: String(parent.name)
        };
    },

    listProjectItems: function (args) {
        var proj = requireProject();
        var limit = args.limit ? args.limit : 1000;
        var offset = args.offset ? args.offset : 0;
        var includeMedia = args.includeMedia === true;
        var out = [];
        walkItems(proj.rootItem, '', out, includeMedia, offset + limit);
        return {
            total: out.length,
            offset: offset,
            limit: limit,
            items: out.slice(offset, offset + limit)
        };
    },

    findProjectItem: function (args) {
        var proj = requireProject();
        if (!args.query) { throw new Error('query is required'); }
        var q = String(args.query).toLowerCase();
        var all = [];
        walkItems(proj.rootItem, '', all, true, 100000);
        var matches = [];
        var i;
        for (i = 0; i < all.length; i++) {
            if (String(all[i].name).toLowerCase().indexOf(q) !== -1) { matches.push(all[i]); }
        }
        return { query: args.query, matchCount: matches.length, matches: matches };
    },

    removeProjectItem: function (args) {
        var proj = requireProject();
        if (!args.nodeId) { throw new Error('nodeId is required'); }
        var all = [];
        /* find the live ProjectItem matching nodeId by re-walking with live refs */
        function findLive(bin) {
            var kids = bin.children;
            var i;
            for (i = 0; i < kids.numItems; i++) {
                var it = kids[i];
                if (String(it.nodeId) === String(args.nodeId)) { return it; }
                if (it.type === 2) {
                    var d = findLive(it);
                    if (d) { return d; }
                }
            }
            return null;
        }
        var item = findLive(proj.rootItem);
        if (!item) { throw new Error('No project item with nodeId=' + args.nodeId); }
        if (item.type === 2) {
            item.deleteBin();
            return { removed: true, kind: 'BIN', name: String(args.nodeId) };
        }
        throw new Error('Only empty/whole BINs can be deleted via the stable DOM. ' +
            'For individual clips, delete them in the Premiere UI.');
    },

    listSequences: function () {
        var proj = requireProject();
        var seqs = proj.sequences;
        var out = [];
        var i;
        for (i = 0; i < seqs.numSequences; i++) {
            var s = seqs[i];
            out.push({
                index: i,
                name: String(s.name),
                sequenceID: String(s.sequenceID),
                videoTracks: s.videoTracks.numTracks,
                audioTracks: s.audioTracks.numTracks,
                frameWidth: s.frameSizeHorizontal,
                frameHeight: s.frameSizeVertical
            });
        }
        var act = activeSeqOrNull();
        return {
            count: out.length,
            activeSequenceID: act ? String(act.sequenceID) : null,
            sequences: out
        };
    },

    getActiveSequence: function () {
        var act = activeSeqOrNull();
        if (!act) { return null; }
        return {
            name: String(act.name),
            sequenceID: String(act.sequenceID),
            videoTracks: act.videoTracks.numTracks,
            audioTracks: act.audioTracks.numTracks,
            frameWidth: act.frameSizeHorizontal,
            frameHeight: act.frameSizeVertical
        };
    },

    setActiveSequence: function (args) {
        var proj = requireProject();
        if (!args.sequenceId) { throw new Error('sequenceId is required'); }
        var ok = proj.openSequence(String(args.sequenceId));
        var act = activeSeqOrNull();
        return { ok: ok === true || ok === undefined, activeSequenceID: act ? String(act.sequenceID) : null };
    },

    openSequence: function (args) {
        return this.setActiveSequence(args);
    },

    createSequence: function (args) {
        var proj = requireProject();
        if (!args.name) { throw new Error('name is required'); }
        /* VERIFIED on PPro 25.5: app.project.createNewSequence opens the modal
           "New Sequence" dialog regardless of the 2nd argument (preset path or id)
           and regardless of path format. This is a Premiere scripting limitation.
           The call blocks until the dialog is confirmed on screen; if a presetPath
           was supplied it is offered in the dialog. The bridge timeout will report
           a modal-dialog situation if nobody confirms it. */
        var second = args.presetPath ? String(args.presetPath) : mcpGuid();
        var seq = proj.createNewSequence(String(args.name), second);
        return {
            created: !!seq && seq !== 0,
            name: String(args.name),
            sequenceID: (seq && seq !== 0) ? String(seq.sequenceID) : null,
            note: 'Premiere may show its modal New Sequence dialog; confirm it on screen to finish.'
        };
    },

    getSequenceTracks: function (args) {
        var seq = getSeqById(args.sequenceId);
        var includeClips = args.includeClips === false ? false : true;
        function readTracks(coll, kind) {
            var arr = [];
            var i, j;
            for (i = 0; i < coll.numTracks; i++) {
                var t = coll[i];
                var trackObj = {
                    index: i,
                    kind: kind,
                    name: String(t.name),
                    clipCount: t.clips.numItems
                };
                if (includeClips) {
                    var clips = [];
                    for (j = 0; j < t.clips.numItems; j++) {
                        var c = t.clips[j];
                        var clipObj = { name: String(c.name) };
                        try { clipObj.startSeconds = c.start.seconds; } catch (e) {}
                        try { clipObj.endSeconds = c.end.seconds; } catch (e) {}
                        try { clipObj.inSeconds = c.inPoint.seconds; } catch (e) {}
                        try { clipObj.outSeconds = c.outPoint.seconds; } catch (e) {}
                        clips.push(clipObj);
                    }
                    trackObj.clips = clips;
                }
                arr.push(trackObj);
            }
            return arr;
        }
        return {
            sequence: String(seq.name),
            sequenceID: String(seq.sequenceID),
            video: readTracks(seq.videoTracks, 'video'),
            audio: readTracks(seq.audioTracks, 'audio')
        };
    },

    addMarker: function (args) {
        var seq = getSeqById(args.sequenceId);
        var t = (typeof args.timeSeconds === 'number') ? args.timeSeconds : 0;
        var m = seq.markers.createMarker(t);
        if (args.name) { m.name = String(args.name); }
        if (args.comment) { m.comments = String(args.comment); }
        if (args.type) {
            var ty = String(args.type).toLowerCase();
            try {
                if (ty === 'chapter') { m.setTypeAsChapter(); }
                else if (ty === 'weblink') { m.setTypeAsWebLink(); }
                else if (ty === 'segmentation') { m.setTypeAsSegmentation(); }
                else { m.setTypeAsComment(); }
            } catch (e) {}
        }
        return { created: true, name: String(m.name), startSeconds: m.start.seconds, type: String(m.type) };
    },

    listMarkers: function (args) {
        var seq = getSeqById(args.sequenceId);
        var mc = seq.markers;
        var out = [];
        var m = mc.getFirstMarker();
        while (m) {
            out.push({
                name: String(m.name),
                comments: String(m.comments),
                startSeconds: m.start.seconds,
                endSeconds: m.end.seconds,
                type: String(m.type),
                guid: String(m.guid)
            });
            m = mc.getNextMarker(m);
        }
        return { count: out.length, markers: out };
    },

    exportSequenceDirect: function (args) {
        var seq = getSeqById(args.sequenceId);
        if (!args.outputPath) { throw new Error('outputPath is required'); }
        if (!args.presetPath) { throw new Error('presetPath (.epr) is required'); }
        var wa = 0;
        var range = args.range ? String(args.range).toLowerCase() : 'entire';
        if (range === 'inout') { wa = 1; }
        else if (range === 'workarea') { wa = 2; }
        try {
            if (app.encoder) {
                if (wa === 0 && app.encoder.ENCODE_ENTIRE !== undefined) { wa = app.encoder.ENCODE_ENTIRE; }
                else if (wa === 1 && app.encoder.ENCODE_IN_TO_OUT !== undefined) { wa = app.encoder.ENCODE_IN_TO_OUT; }
                else if (wa === 2 && app.encoder.ENCODE_WORKAREA !== undefined) { wa = app.encoder.ENCODE_WORKAREA; }
            }
        } catch (e) {}
        var ok = seq.exportAsMediaDirect(String(args.outputPath), String(args.presetPath), wa);
        var f = new File(args.outputPath);
        return {
            exported: ok === true || f.exists,
            outputPath: String(args.outputPath),
            fileExists: f.exists,
            fileSizeBytes: f.exists ? f.length : 0,
            sequence: String(seq.name),
            range: range
        };
    },

    runMenuCommand: function (args) {
        if (args.menuId === undefined || args.menuId === null) { throw new Error('menuId is required'); }
        app.enableQE();
        if (typeof qe === 'undefined') { throw new Error('QE DOM unavailable.'); }
        qe.executeMenuCommand(args.menuId);
        return { executed: true, menuId: args.menuId };
    },

    /* ===== AUTO-EDIT ENGINE (verified primitives) ===== */

    newSequenceFromPreset: function (args) {
        var proj = requireProject();
        if (!args.presetPath) { throw new Error('presetPath (.sqpreset) is required'); }
        var s = proj.newSequence(String(args.name || 'Sequence'), String(args.presetPath));
        return {
            created: !!s && s !== 0,
            name: (s && s !== 0) ? String(s.name) : null,
            sequenceID: (s && s !== 0) ? String(s.sequenceID) : null
        };
    },

    placeClip: function (args) {
        var seq = requireActiveSeq();
        var item = args.mediaPath ? importAndResolve(args.mediaPath)
                 : (args.nodeId ? findLiveById(requireProject().rootItem, args.nodeId) : null);
        if (!item) { throw new Error('Could not resolve media: ' + (args.mediaPath || args.nodeId)); }
        if (typeof args.inSeconds === 'number') { try { item.setInPoint(secToTicks(args.inSeconds), 4); } catch (e) {} }
        if (typeof args.outSeconds === 'number') { try { item.setOutPoint(secToTicks(args.outSeconds), 4); } catch (e) {} }
        var vIdx = (args.videoTrack ? args.videoTrack : 1) - 1;
        var vt = seq.videoTracks[vIdx];
        if (!vt) { throw new Error('Video track ' + (vIdx + 1) + ' does not exist.'); }
        var at = (typeof args.atSeconds === 'number') ? args.atSeconds : 0;
        if (args.ripple === true) { vt.insertClip(item, at); } else { vt.overwriteClip(item, at); }
        var placed = null, best = 1e12, k;
        for (k = 0; k < vt.clips.numItems; k++) {
            var c = vt.clips[k]; var d = Math.abs(c.start.seconds - at);
            if (d < best) { best = d; placed = c; }
        }
        return {
            placed: true, videoTrack: vIdx + 1, atSeconds: at,
            name: placed ? String(placed.name) : null,
            startSec: placed ? placed.start.seconds : null,
            endSec: placed ? placed.end.seconds : null
        };
    },

    addTitle: function (args) {
        var seq = requireActiveSeq();
        if (args.text === undefined || args.text === null) { throw new Error('text is required'); }
        var mogrt = args.mogrtPath ? String(args.mogrtPath) : DEFAULT_TITLE_MOGRT;
        var vIdx = (args.videoTrack ? args.videoTrack : 2) - 1;
        var at = (typeof args.atSeconds === 'number') ? args.atSeconds : 0;
        var ti = seq.importMGT(mogrt, secToTicks(at), vIdx, 0);
        if (!ti) { throw new Error('importMGT returned nothing for ' + mogrt); }
        var warn = [];
        try {
            var tc = findComponentByName(ti, ['Text']);
            if (tc && tc.properties.numItems > 0) { tc.properties[0].setValue(String(args.text), true); }
            else { warn.push('text component not found'); }
        } catch (e) { warn.push('setText: ' + e.toString()); }
        if (typeof args.durationSeconds === 'number') {
            try { var T = ti.end; T.seconds = at + args.durationSeconds; ti.end = T; }
            catch (e2) { warn.push('setDuration: ' + e2.toString()); }
        }
        return { created: true, text: String(args.text), atSeconds: at, videoTrack: vIdx + 1, warnings: warn };
    },

    addAudio: function (args) {
        var seq = requireActiveSeq();
        var item = args.mediaPath ? importAndResolve(args.mediaPath)
                 : (args.nodeId ? findLiveById(requireProject().rootItem, args.nodeId) : null);
        if (!item) { throw new Error('Could not resolve audio: ' + (args.mediaPath || args.nodeId)); }
        if (typeof args.inSeconds === 'number') { try { item.setInPoint(secToTicks(args.inSeconds), 2); } catch (e) {} }
        if (typeof args.outSeconds === 'number') { try { item.setOutPoint(secToTicks(args.outSeconds), 2); } catch (e) {} }
        var aIdx = (args.audioTrack ? args.audioTrack : 1) - 1;
        var atrk = seq.audioTracks[aIdx];
        if (!atrk) { throw new Error('Audio track ' + (aIdx + 1) + ' does not exist.'); }
        var at = (typeof args.atSeconds === 'number') ? args.atSeconds : 0;
        if (args.ripple === true) { atrk.insertClip(item, at); } else { atrk.overwriteClip(item, at); }
        return { placed: true, audioTrack: aIdx + 1, atSeconds: at };
    },

    addTransition: function (args) {
        app.enableQE();
        if (typeof qe === 'undefined' || !qe.project) { throw new Error('QE DOM unavailable.'); }
        var qp = qe.project;
        var vIdx = (args.videoTrack ? args.videoTrack : 1) - 1;
        var qt = qp.getActiveSequence().getVideoTrackAt(vIdx);
        var ci = (typeof args.clipIndex === 'number') ? args.clipIndex : 0;
        var item = qt.getItemAt(ci);
        var name = args.name ? String(args.name) : 'Cross Dissolve';
        var trans = qp.getVideoTransitionByName(name);
        if (!trans) { throw new Error('Transition not found: ' + name); }
        var durFrames = String(Math.round((typeof args.durationSeconds === 'number' ? args.durationSeconds : 0.5) * 25));
        var pos = (typeof args.position === 'number') ? args.position : 0.5;
        try { item.addTransition(trans, true, durFrames, '0', pos, false, false); }
        catch (e) { item.addTransition(trans); }
        return { added: true, name: name, videoTrack: vIdx + 1, clipIndex: ci };
    },

    addEffect: function (args) {
        app.enableQE();
        if (!args.name) { throw new Error('effect name is required'); }
        if (typeof qe === 'undefined' || !qe.project) { throw new Error('QE DOM unavailable.'); }
        var vIdx = (args.videoTrack ? args.videoTrack : 1) - 1;
        var ci = (typeof args.clipIndex === 'number') ? args.clipIndex : 0;
        var item = qe.project.getActiveSequence().getVideoTrackAt(vIdx).getItemAt(ci);
        var fx = qe.project.getVideoEffectByName(String(args.name));
        if (!fx) { throw new Error('Effect not found: ' + args.name); }
        item.addVideoEffect(fx);
        return { added: true, name: String(args.name), videoTrack: vIdx + 1, clipIndex: ci };
    },

    /* Batch-add markers (e.g. on detected beats). */
    addMarkers: function (args) {
        var seq = getSeqById(args.sequenceId);
        var mks = args.markers || [];
        var made = 0, i;
        for (i = 0; i < mks.length; i++) {
            var m = mks[i];
            var t = (typeof m.timeSeconds === 'number') ? m.timeSeconds : 0;
            var mk = seq.markers.createMarker(t);
            if (m.name) { mk.name = String(m.name); }
            if (m.comment) { mk.comments = String(m.comment); }
            made++;
        }
        return { created: made, sequence: String(seq.name) };
    },

    /* Keyframe a clip's Motion/Opacity property: organic ease/bezier dynamics. */
    keyframeClip: function (args) {
        var seq = requireActiveSeq();
        var vIdx = (args.videoTrack ? args.videoTrack : 1) - 1;
        var vt = seq.videoTracks[vIdx];
        if (!vt) { throw new Error('Video track ' + (vIdx + 1) + ' does not exist.'); }
        var ci = (typeof args.clipIndex === 'number') ? args.clipIndex : 0;
        var clip = clipAt(vt, ci);
        var prop = String(args.property || 'scale');
        var p = resolveAnimProp(clip, prop);
        if (!p) { throw new Error('Animatable property not found: ' + prop); }
        if (!p.areKeyframesSupported()) { throw new Error(prop + ' does not support keyframes.'); }
        var TPS = 254016000000;
        var start = clip.start.seconds;
        if (!p.isTimeVarying()) { p.setTimeVarying(true); }
        var interpMap = { linear: 0, hold: 1, bezier: 2, ease: 2, easein: 2, easeout: 2, easeinout: 2, auto: 2 };
        var keys = args.keys || [];
        var made = 0, i;
        for (i = 0; i < keys.length; i++) {
            var k = keys[i];
            var ticks = String(Math.round((start + (k.at || 0)) * TPS));
            p.addKey(ticks);
            p.setValueAtKey(ticks, k.value, true);
            var it = k.interp ? String(k.interp).toLowerCase() : 'bezier';
            var iv = (interpMap[it] !== undefined) ? interpMap[it] : 2;
            try { p.setInterpolationTypeAtKey(ticks, iv, true); } catch (e) {}
            made++;
        }
        var total = null;
        try { var kk = p.getKeys(); total = kk ? kk.length : null; } catch (e) {}
        return {
            keyframed: true, property: String(p.displayName), clip: String(clip.name),
            videoTrack: vIdx + 1, clipIndex: ci, keysSet: made, totalKeys: total
        };
    },

    /* Place a media clip as an OVERLAY (light leak / dust / grain) with a blend mode. */
    addOverlay: function (args) {
        var seq = requireActiveSeq();
        var vIdx = (args.videoTrack ? args.videoTrack : 2) - 1;
        this.placeClip({
            mediaPath: args.mediaPath, nodeId: args.nodeId, videoTrack: vIdx + 1,
            atSeconds: (args.atSeconds || 0), inSeconds: args.inSeconds, outSeconds: args.outSeconds
        });
        var vt = seq.videoTracks[vIdx];
        var at = (args.atSeconds || 0), clip = null, best = 1e12, k;
        for (k = 0; k < vt.clips.numItems; k++) { var c = vt.clips[k]; var d = Math.abs(c.start.seconds - at); if (d < best) { best = d; clip = c; } }
        var warn = [];
        if (clip) {
            var opa = findComponentByName(clip, ['Opacity', 'Deckkraft']);
            if (opa) {
                if (args.blendMode) {
                    var map = { normal: 0, darken: 2, multiply: 3, lighten: 7, screen: 8, 'linear dodge': 10, add: 10, overlay: 12, 'soft light': 13, 'hard light': 14 };
                    var bv = map[String(args.blendMode).toLowerCase()];
                    if (bv === undefined) { bv = 8; }
                    var bm = (opa.properties.numItems > 1) ? opa.properties[1] : null; // [1] = blend mode
                    if (bm) { try { bm.setValue(bv, true); } catch (e) { warn.push('blendMode: ' + e.toString()); } }
                }
                if (typeof args.opacity === 'number') {
                    try { opa.properties[0].setValue(args.opacity, true); } catch (e) { warn.push('opacity: ' + e.toString()); }
                }
            }
        }
        return { overlay: true, videoTrack: vIdx + 1, atSeconds: at, blendMode: args.blendMode || null, opacity: (typeof args.opacity === 'number') ? args.opacity : null, warnings: warn };
    },

    /* Add Lumetri Color to a clip (QE). Setting params/LUT is fragile -> report params honestly. */
    applyLumetri: function (args) {
        app.enableQE();
        if (typeof qe === 'undefined' || !qe.project) { throw new Error('QE DOM unavailable.'); }
        var vIdx = (args.videoTrack ? args.videoTrack : 1) - 1;
        var ci = (typeof args.clipIndex === 'number') ? args.clipIndex : 0;
        var qitem = qe.project.getActiveSequence().getVideoTrackAt(vIdx).getItemAt(ci);
        var fx = qe.project.getVideoEffectByName('Lumetri Color');
        if (!fx) { throw new Error('Lumetri Color effect not found.'); }
        qitem.addVideoEffect(fx);
        var seq = app.project.activeSequence;
        var clip = seq.videoTracks[vIdx].clips[ci];
        var lum = findComponentByName(clip, ['Lumetri Color', 'Lumetri-Farbe', 'Lumetri']);
        var params = [], i;
        if (lum) { for (i = 0; i < lum.properties.numItems && i < 80; i++) { params.push(String(lum.properties[i].displayName)); } }
        return {
            applied: true, videoTrack: vIdx + 1, clipIndex: ci, paramCount: params.length, lumetriParams: params,
            note: 'Lumetri added. Setting LUT/params via script is version-fragile; for a reliable grade bake it into the Remotion render.'
        };
    },

    /* Orchestrate a full timeline from an edit-spec (single atomic host call). */
    buildTimeline: function (spec) {
        var report = { steps: [], warnings: [] };
        spec = spec || {};
        if (spec.sequence && spec.sequence.presetPath) {
            var r = this.newSequenceFromPreset({ name: spec.sequence.name, presetPath: spec.sequence.presetPath });
            report.sequence = r; report.steps.push('sequence:' + r.sequenceID);
        }
        var seq = activeSeqOrNull();
        if (!seq) { throw new Error('No active sequence. Provide sequence.presetPath in the spec.'); }
        var i;
        if (spec.video) { for (i = 0; i < spec.video.length; i++) { try { var v = spec.video[i];
            this.placeClip({ mediaPath: v.path, nodeId: v.nodeId, videoTrack: v.track || 1, atSeconds: v.at || 0, inSeconds: v['in'], outSeconds: v.out, ripple: v.ripple });
            report.steps.push('video:' + (v.path || v.nodeId)); } catch (e) { report.warnings.push('video[' + i + ']: ' + e.toString()); } } }
        if (spec.audio) { for (i = 0; i < spec.audio.length; i++) { try { var au = spec.audio[i];
            this.addAudio({ mediaPath: au.path, audioTrack: au.track || 1, atSeconds: au.at || 0, inSeconds: au['in'], outSeconds: au.out });
            report.steps.push('audio:' + au.path); } catch (e) { report.warnings.push('audio[' + i + ']: ' + e.toString()); } } }
        if (spec.titles) { for (i = 0; i < spec.titles.length; i++) { try { var t = spec.titles[i];
            this.addTitle({ text: t.text, atSeconds: t.at || 0, durationSeconds: t.duration, videoTrack: t.track || 2, mogrtPath: t.mogrt });
            report.steps.push('title:' + t.text); } catch (e) { report.warnings.push('title[' + i + ']: ' + e.toString()); } } }
        if (spec.transitions) { for (i = 0; i < spec.transitions.length; i++) { try { this.addTransition(spec.transitions[i]);
            report.steps.push('transition'); } catch (e) { report.warnings.push('transition[' + i + ']: ' + e.toString()); } } }
        if (spec.effects) { for (i = 0; i < spec.effects.length; i++) { try { this.addEffect(spec.effects[i]);
            report.steps.push('effect:' + spec.effects[i].name); } catch (e) { report.warnings.push('effect[' + i + ']: ' + e.toString()); } } }
        report.activeSequence = { name: String(seq.name), sequenceID: String(seq.sequenceID) };
        return report;
    },

    /* dispatcher: fn is a string, args is a native ES3 object */
    dispatch: function (fn, args) {
        try {
            if (typeof fn !== 'string' || fn === 'dispatch' || fn === 'runRaw' ||
                !this[fn] || typeof this[fn] !== 'function') {
                return MCP_JSON.stringify({ ok: false, error: 'Unknown host function: ' + fn });
            }
            var result = this[fn](args || {});
            return MCP_JSON.stringify({ ok: true, result: (result === undefined ? null : result) });
        } catch (e) {
            var msg = (e && e.toString) ? e.toString() : String(e);
            var stack = (e && e.line !== undefined) ? ('line ' + e.line + (e.fileName ? (' in ' + e.fileName) : '')) : undefined;
            return MCP_JSON.stringify({ ok: false, error: msg, stack: stack });
        }
    },

    /* raw escape hatch: code is a string */
    runRaw: function (code) {
        try {
            var result = eval(String(code));
            return MCP_JSON.stringify({ ok: true, result: (result === undefined ? null : result) });
        } catch (e) {
            return MCP_JSON.stringify({ ok: false, error: (e && e.toString) ? e.toString() : String(e) });
        }
    }
};

/* expose on the ExtendScript global ($) so the panel can call it */
$._PPRO_MCP = _PPRO_MCP;

/* a tiny sentinel the panel can evalScript to confirm the host loaded */
$._PPRO_MCP_READY = '1';
