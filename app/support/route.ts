import { serviceDocument } from '../../lib/service-documents';

export function GET() {
  return serviceDocument('support');
}
