import { version } from '../../package.json';
import { Glass } from './Glass.jsx';
import { Glyphs } from './Glyphs.jsx';

export function PanelSignature() {
  return (
    <Glass as="footer" tier="bare" glyphs data-quiet="" className="panel-signature">
      <Glyphs text={`Powered by Blake (${version}) / OpenWrt 25.12.6 (r33311-981c978eff) Compiled by Lucascent`} />
    </Glass>
  );
}
