import type { ApiEnvelope, BuyResponse, Item, Lesson, QuizQuestion, SubmitRequest, SubmitResponse, Topic, User, AdminQuestion } from './types';

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message); this.name = 'ApiError'; }
}

export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload: ApiEnvelope<T>;
  try { payload = await response.json() as ApiEnvelope<T>; }
  catch { throw new ApiError('Invalid server response', response.status); }
  if (!response.ok || payload.success === false) throw new ApiError(payload.message ?? 'Request failed', response.status);
  return (payload.data ?? payload) as T;
}

export const login = (username: string, password: string): Promise<User> => request('POST', '/api/login', { username, password });
export const loginWithEmail = (email: string, password: string): Promise<User> => request('POST', '/api/login', { email, password });
export const registerAccount = (email: string, password: string, displayName: string, avatarId: string): Promise<User> =>
  request('POST', '/api/register', { email, password, displayName, avatarId });
export const logout = (): Promise<{ message: string }> => request('POST', '/api/logout');
export const getMe = (): Promise<User> => request('GET', '/api/me');
export const updateAvatar = (avatarId: string): Promise<User> => request('PATCH', '/api/me/avatar', { avatarId });
export const updateProfile = (displayName: string, avatarId: string): Promise<User> =>
  request('PATCH', '/api/me/profile', { displayName, avatarId });
export const getTopics = (): Promise<Topic[]> => request('GET', '/api/topics');
export const getLessons = (topicId: number): Promise<Lesson[]> => request('GET', `/api/topics/${topicId}/lessons`);
export const getQuestions = (topicId: number): Promise<QuizQuestion[]> => request('GET', `/api/topics/${topicId}/questions`); // CHANGED: QuizQuestion[]
export const getMixedQuestions = (): Promise<QuizQuestion[]> => request('GET', '/api/quiz/mixed/questions'); // NEW
export const submitQuiz = (body: SubmitRequest): Promise<SubmitResponse> => request('POST', '/api/quiz/submit', body);
export type MyQuiz = { id: number; title: string; questionCount: number; joinCode?: string | null };
export type MyQuizQuestionSet = { quiz: Pick<MyQuiz, 'id' | 'title'>; questions: AdminQuestion[] };
export type MyQuestionDraft = Pick<AdminQuestion, 'text' | 'options' | 'answerIndex' | 'explanation'>;
export type ShareResponse = { quizId: number; joinCode: string };
export type JoinQuizResponse = {
  quiz: { id: number; title: string; joinCode: string };
  questions: QuizQuestion[];
  pointsEnabled: boolean;
};
export const getMyQuizzes = (): Promise<MyQuiz[]> => request('GET', '/api/my/quizzes');
export const createMyQuiz = (title: string): Promise<MyQuiz> => request('POST', '/api/my/quizzes', { title });
export const renameMyQuiz = (id: number, title: string): Promise<Pick<MyQuiz, 'id' | 'title'>> =>
  request('PUT', `/api/my/quizzes/${id}`, { title });
export const deleteMyQuiz = (id: number): Promise<{ message: string }> => request('DELETE', `/api/my/quizzes/${id}`);
export const getMyQuizQuestions = (id: number): Promise<MyQuizQuestionSet> =>
  request('GET', `/api/my/quizzes/${id}/questions`);
export const createMyQuestion = (quizId: number, body: MyQuestionDraft): Promise<AdminQuestion> =>
  request('POST', `/api/my/quizzes/${quizId}/questions`, body);
export const updateMyQuestion = (id: number, body: MyQuestionDraft): Promise<AdminQuestion> =>
  request('PUT', `/api/my/questions/${id}`, body);
export const deleteMyQuestion = (id: number): Promise<{ message: string }> =>
  request('DELETE', `/api/my/questions/${id}`);
export const shareMyQuiz = (id: number): Promise<ShareResponse> =>
  request('POST', `/api/my/quizzes/${id}/share`);
export const unshareMyQuiz = (id: number): Promise<{ message: string }> =>
  request('DELETE', `/api/my/quizzes/${id}/share`);
export const joinQuizByCode = (code: string): Promise<JoinQuizResponse> =>
  request('GET', `/api/quiz/join/${encodeURIComponent(code)}`);
export const getItems = (): Promise<Item[]> => request('GET', '/api/canteen/items');
export const buyItem = (itemId: number): Promise<BuyResponse> => request('POST', '/api/canteen/buy', { itemId });
export const getPoints = (): Promise<{ points: number }> => request('GET', '/api/points');
export const createTopic = (body: Pick<Topic, 'title' | 'ownerId' | 'isPublic'>): Promise<Topic> => request('POST', '/api/admin/topics', body);
export const updateTopic = (id: number, body: Partial<Topic>): Promise<Topic> => request('PUT', `/api/admin/topics/${id}`, body);
export const deleteTopic = (id: number): Promise<void> => request('DELETE', `/api/admin/topics/${id}`);
export const createLesson = (body: Omit<Lesson, 'id'>): Promise<Lesson> => request('POST', '/api/admin/lessons', body);
export const updateLesson = (id: number, body: Partial<Lesson>): Promise<Lesson> => request('PUT', `/api/admin/lessons/${id}`, body);
export const deleteLesson = (id: number): Promise<void> => request('DELETE', `/api/admin/lessons/${id}`);
export const createQuestion = (body: AdminQuestion): Promise<AdminQuestion> => request('POST', '/api/admin/questions', body);
export const updateQuestion = (id: number, body: Partial<AdminQuestion>): Promise<AdminQuestion> => request('PUT', `/api/admin/questions/${id}`, body);
export const deleteQuestion = (id: number): Promise<void> => request('DELETE', `/api/admin/questions/${id}`);
export const createItem = (body: Omit<Item, 'id'>): Promise<Item> => request('POST', '/api/admin/items', body);
export const updateItem = (id: number, body: Partial<Item>): Promise<Item> => request('PUT', `/api/admin/items/${id}`, body);
export const deleteItem = (id: number): Promise<void> => request('DELETE', `/api/admin/items/${id}`);
