// Checks the sums behind each tab of the data visualiser: 2x2 table from sensitivity,
// specificity and prevalence; NNT; relative versus absolute risk; post-test probability from
// pre-test probability and likelihood ratio (Bayes); and the Fagan nomogram drawing.
// Tests marked "todo" record a place where the tool differs from the usual convention:
// they are reported but do not fail the run until someone decides.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { openPage, closeBrowser } from './helpers.mjs';

after(closeBrowser);

let page;
async function run(fn, arg) {
    page ??= await openPage();
    return page.evaluate(fn, arg);
}

test('loads with no script errors', async () => {
    const p = await openPage();
    assert.deepEqual(p.errors, []);
});

test('2x2 table: sensitivity 95%, specificity 90%, prevalence 10%, 1,000 people', async () => {
    const r = await run(() => { Object.assign(state.diagnostic, { sensitivity: 95, specificity: 90, prevalence: 10, population: 1000 }); return calculateDiagnostic(); });
    assert.deepEqual(r, { truePositive: 95, falseNegative: 5, trueNegative: 810, falsePositive: 90 });
});

test('NNT is 100 divided by the absolute risk reduction; no benefit gives none', async () => {
    assert.equal(await run(() => { Object.assign(state.nnt, { baselineRisk: 10, treatmentRisk: 6 }); return calculateNNT(); }), 25);
    assert.equal(await run(() => { Object.assign(state.nnt, { baselineRisk: 6, treatmentRisk: 6 }); return calculateNNT(); }), null);
});

test('NNT is rounded up to the next whole patient (ARR 3% gives 34)', { todo: 'tool rounds to the nearest whole number, so ARR 3% (33.3) shows 33' }, async () => {
    assert.equal(await run(() => { Object.assign(state.nnt, { baselineRisk: 10, treatmentRisk: 7 }); return calculateNNT(); }), 34);
});

test('relative risk reduction 50% of a 10% baseline is 5 points, new risk 5%', async () => {
    const r = await run(() => { Object.assign(state.relative, { baselineRisk: 10, relativeReduction: 50 }); return calculateRelativeRisk(); });
    assert.deepEqual(r, { absoluteReduction: '5.0', newRisk: '5.0' });
});

test('Bayes: pre-test 20% with LR 5 gives 55.6%; LR 1 changes nothing; impossible inputs give none', async () => {
    const post = (pre, lr) => run(([pre, lr]) => { Object.assign(state.likelihood, { preTestProb: pre, likelihoodRatio: lr }); return calculateLikelihood().postTestProb; }, [pre, lr]);
    assert.equal((await post(20, 5)).toFixed(1), '55.6'); // odds 0.25 x 5 = 1.25 -> 1.25/2.25
    assert.equal((await post(30, 1)).toFixed(1), '30.0');
    assert.equal((await post(50, 0.1)).toFixed(1), '9.1');
    assert.equal(await post(0, 5), null);
    assert.equal(await post(20, 0), null);
});

test('risk tables: every score has a risk between 0 and 100%', async () => {
    const bad = await run(() => {
        const out = [];
        for (const [k, s] of Object.entries(riskScenarios)) for (const sc of Object.values(s.scores))
            for (const [pt, v] of Object.entries(sc.points)) if (!(typeof v === 'number' && v >= 0 && v <= 100)) out.push(`${k} ${pt}: ${v}`);
        return out;
    });
    assert.deepEqual(bad, []);
});

// In a Fagan nomogram a straight line from the pre-test probability through the likelihood
// ratio meets the post-test probability.
async function nomogramGap(pre, lr) {
    return run(([pre, lr]) => {
        const post = (pre / (100 - pre)) * lr / (1 + (pre / (100 - pre)) * lr) * 100;
        const box = document.createElement('div');
        box.innerHTML = createFaganNomogram(pre, lr, post);
        const line = box.querySelector('line[stroke="#ef4444"]');
        const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => Number(line.getAttribute(a)));
        const dots = [...box.querySelectorAll('circle')].map((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]);
        const [cx, cy] = dots.find(([x]) => x > x1 + 1 && x < x2 - 1);
        const yOnLine = y1 + (y2 - y1) * (cx - x1) / (x2 - x1);
        return Math.abs(yOnLine - cy);
    }, [pre, lr]);
}

test('nomogram: with a likelihood ratio of 1 the dot sits on the line', async () => {
    assert.ok(await nomogramGap(50, 1) < 1);
});

test('nomogram: the likelihood ratio dot sits on the line for any pre-test probability', { todo: 'the likelihood ratio dot is plotted at full log scale, so it is off the red line unless LR is 1 (about 49 px off for 20% and LR 5); a Fagan nomogram inverts the post-test axis and uses half the log scale for LR' }, async () => {
    assert.ok(await nomogramGap(20, 5) < 1, `gap ${await nomogramGap(20, 5)} px`);
});
