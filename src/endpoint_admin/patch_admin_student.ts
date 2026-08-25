import { Function_getAdminAuthenticated, Function_getD1, Function_getFuncionName, Function_getResponseError, Function_getTrimmedStringOrUndefined, Function_isError, Function_patchD1 } from "../function_global"


type Type_PatchAdminStudentBody = {
	student_uuid: string;
	credit_student?: number;
}

type Type_PatchAdminStudentResponse = {
	student: Type_objectAdminStudentResponse;
}


export class Class_PatchAdminStudent {
	public static async main(Parameter_request: Request, Parameter_env: Env, Parameter_context: ExecutionContext): Promise<Response> {
		try {
			// \/ Autentica admin pelo JWT
			const Const_adminAuthenticated = await Function_getAdminAuthenticated(Parameter_request, Parameter_env, false)
			if (Function_isError(Const_adminAuthenticated)) {
				return Function_getResponseError(Const_adminAuthenticated, 451, 'Unauthorized admin JWT')
			}
			// /\ Autentica admin pelo JWT

			// \/ Le body e valida entrada obrigatoria
			let Const_bodyUnknown: unknown
			try {
				Const_bodyUnknown = await Parameter_request.json()
			}
			catch (Parameter_error) {
				return Function_getResponseError({ typ: 'catch', msg: 'Invalid JSON body', inf: Parameter_error, loc: Function_getFuncionName(), err: true }, 452, 'Invalid JSON body')
			}

			if (typeof Const_bodyUnknown !== 'object' || Const_bodyUnknown === null) {
				return Function_getResponseError({ typ: 'logical', msg: 'Body must be a valid object', inf: { Const_bodyUnknown }, loc: Function_getFuncionName(), err: true }, 453, 'Body must be object')
			}

			const Const_body = Const_bodyUnknown as Partial<Type_PatchAdminStudentBody>
			const Const_studentUuid = Function_getTrimmedStringOrUndefined(Const_body.student_uuid)
			if (typeof Const_studentUuid !== 'string') {
				return Function_getResponseError({ typ: 'logical', msg: 'student_uuid is required', inf: { Const_body }, loc: Function_getFuncionName(), err: true }, 454, 'Missing student_uuid')
			}
			// /\ Le body e valida entrada obrigatoria

			// \/ Valida campos opcionais
			const Const_hasCreditStudent = Object.prototype.hasOwnProperty.call(Const_body, 'credit_student')
			if (!Const_hasCreditStudent) {
				return Function_getResponseError({ typ: 'logical', msg: 'At least one optional field must be provided to patch student', inf: { Const_body }, loc: Function_getFuncionName(), err: true }, 455, 'No fields to patch')
			}

			// Valor absoluto, nao incremento: o admin define quantos creditos o aluno passa a ter.
			const Const_creditStudent = Const_body.credit_student
			if (typeof Const_creditStudent !== 'number' || !Number.isInteger(Const_creditStudent) || Const_creditStudent < 0) {
				return Function_getResponseError({ typ: 'logical', msg: 'credit_student must be an integer greater than or equal to zero', inf: { credit_student: Const_body.credit_student }, loc: Function_getFuncionName(), err: true }, 456, 'Invalid credit_student')
			}
			// /\ Valida campos opcionais

			// \/ Garante que aluno existe
			const Const_studentArray = await Function_getD1(Parameter_env, 'student', 1, 1, ['student_uuid'], { student_uuid: Const_studentUuid })
			if (Function_isError(Const_studentArray)) {
				return Function_getResponseError(Const_studentArray, 457, 'Error fetching student to patch')
			}

			if (Const_studentArray.length <= 0) {
				return Function_getResponseError({ typ: 'logical', msg: 'student_uuid was not found', inf: { Const_studentUuid }, loc: Function_getFuncionName(), err: true }, 458, 'Student not found')
			}
			// /\ Garante que aluno existe

			// \/ Atualiza aluno no D1
			const Const_dataUpdate: Partial<Type_tableD1StudentGet> = {
				credit_student: Const_creditStudent
			}

			const Const_studentUpdated = await Function_patchD1(Parameter_env, 'student', Const_dataUpdate, { student_uuid: Const_studentUuid }, ['*'])
			if (Function_isError(Const_studentUpdated)) {
				return Function_getResponseError(Const_studentUpdated, 459, 'Error patching student')
			}
			// /\ Atualiza aluno no D1

			const Const_responseBody: Type_PatchAdminStudentResponse = {
				student: Const_studentUpdated
			}

			return new Response(JSON.stringify(Const_responseBody), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } })
		}
		catch (Parameter_error) {
			return Function_getResponseError({ typ: 'catch', msg: 'Unhandled error patching admin student', inf: { Parameter_error, Parameter_context, Parameter_request, Parameter_env }, loc: Function_getFuncionName(), err: true }, 499, 'Unhandled endpoint error')
		}
	}
}
