import { Navigate } from 'react-router-dom';

export default function ManageQuestions() {
  return <Navigate replace to="/admin?nav=questions" />;
}
