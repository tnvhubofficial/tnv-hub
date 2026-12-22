import { Navigate, useParams } from 'react-router-dom';

export default function AdminReview() {
  const { id } = useParams();
  return <Navigate replace to={'/admin?nav=members-all&member='+encodeURIComponent(id)} />;
}
