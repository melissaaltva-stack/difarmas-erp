import { AlertTriangle, CalendarClock, ChevronDown } from 'lucide-react';
import type { CartItem, Product } from '../domain/types';
import { earlierExpiryAlternatives } from '../services/expiryService';
import './expiry-recommendations.css';

export function ExpiryRecommendations({products,cart,fefoProductIds=[]}:{products:Product[];cart:CartItem[];fefoProductIds?:number[]}) {
  // Product-level expiry dates are not authoritative for products managed by FEFO lots.
  const eligible=products.filter(product=>!fefoProductIds.includes(product.id));
  const pairs=cart.filter(item=>!fefoProductIds.includes(item.id)).flatMap(item => earlierExpiryAlternatives(item, eligible).map(candidate => ({current:item, candidate})));
  const recommendations=[...new Map(pairs.map(pair=>[pair.current.id+':'+pair.candidate.id,pair])).values()];
  if (!recommendations.length) return null;
  return <details className="card expiry-recommendations">
    <summary className="expiry-recommendations-toggle">
      <CalendarClock size={18} aria-hidden="true"/>
      <span className="expiry-recommendations-title">Recomendaciones FEFO</span>
      <span className="expiry-recommendations-count farmi-button-count" role="status" aria-live="polite">{recommendations.length} por revisar</span>
      <span className="expiry-recommendations-hint">Verifica antes de sustituir</span>
      <ChevronDown className="expiry-recommendations-chevron" size={18} aria-hidden="true"/>
    </summary>
    <div className="expiry-recommendations-body">
      <p>Existencias vigentes con los mismos principios activos registrados y un vencimiento anterior. No son equivalencias clínicas ni sustituciones automáticas.</p>
      {recommendations.map(({current,candidate})=><div className="expiry-recommendation" key={current.id+'-'+candidate.id}>
        <AlertTriangle size={16} aria-hidden="true"/><span><strong>{candidate.name}</strong><small>Vence {candidate.expiry} · Stock {candidate.stock}. En el carrito está {current.name}, que vence {current.expiry}.</small></span>
      </div>)}
      <small className="helper">No sustituir sin confirmar medicamento, composición, concentración, presentación y vigencia adecuada al tratamiento.</small>
    </div>
  </details>;
}
