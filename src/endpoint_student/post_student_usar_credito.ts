
import { Function_getD1, Function_getFuncionName, Function_getResponseError, Function_getStudentAcquiredContentUuidArray, Function_getStudentAuthenticated, Function_getTrimmedStringOrUndefined, Function_isError, Function_postD1 } from "../function_global"
import { Function_patchStudentCartAtomic } from "./patch_student_carrinho"


type Type_PostStudentUsarCreditoBody = {
	content_uuid: Type_tableD1ContentGet['content_uuid'];
}

type Type_PostStudentUsarCreditoResponse = {
	contentUuid: Type_tableD1ContentGet['content_uuid'];
	creditRemaining: Type_tableD1StudentGet['credit_student'];
	alreadyAcquired?: true; // presente quando o aluno ja tinha o conteudo e nenhum credito foi gasto
}

function Function_mapContentGetToObjectStudentContentResponse(Parameter_contentGet: Type_tableD1ContentGet): Type_objectStudentContentResponse {
	return {
		content_uuid: Parameter_contentGet.content_uuid,
		content_update: Parameter_contentGet.content_update,
		name_content: Parameter_contentGet.name_content,
		student_uuid_content: Parameter_contentGet.student_uuid_content,
		old_price_content: Parameter_contentGet.old_price_content,
		current_price_content: Parameter_contentGet.current_price_content,
		preview_file_uuid_content: Parameter_contentGet.preview_file_uuid_content,
		full_file_uuid_content: Parameter_contentGet.full_file_uuid_content,
		college_uuid_content: Parameter_contentGet.college_uuid_content,
		course_uuid_content: Parameter_contentGet.course_uuid_content,
		prevision_content: Parameter_contentGet.prevision_content,
		verified_content: Parameter_contentGet.verified_content ? 1 : 0
	}
}

// Debita 1 credito de forma atomica. O UPDATE so casa a linha se ainda houver saldo, entao dois
// cliques simultaneos (ou duas abas) nao conseguem gastar o mesmo credito duas vezes: o segundo
// UPDATE simplesmente nao encontra linha e volta zero resultados.
async function Function_debitStudentCreditAtomic(Parameter_env: Env, Parameter_studentUuid: Type_tableD1StudentGet['student_uuid']): Type_errorOr<Promise<{ creditRemaining: Type_tableD1StudentGet['credit_student'] } | null>> {
	try {
		const Const_D1Database = Parameter_env?.D1_somenteAlunosAll2
		if (!Const_D1Database) {
			return { typ: 'logical', msg: 'D1 database not configured', inf: { Const_D1Database }, loc: Function_getFuncionName(), err: true }
		}

		const Const_d1Result = await Const_D1Database.prepare(`
			UPDATE
				student
			SET
				credit_student = credit_student - 1
			WHERE
				student_uuid = ?1
				AND credit_student >= 1
			RETURNING
				credit_student
		`).bind(Parameter_studentUuid).all<{ credit_student: Type_tableD1StudentGet['credit_student']; }>()
		if (Const_d1Result.error || !Const_d1Result.success) {
			return { typ: 'logical', msg: 'Error atomically debiting student credit', inf: { Const_d1Result, Parameter_studentUuid }, loc: Function_getFuncionName(), err: true }
		}

		const Const_row = Const_d1Result.results?.[0]
		if (!Const_row) {
			return null
		}

		return { creditRemaining: Const_row.credit_student }
	}

	catch (Parameter_error) {
		return { typ: 'catch', msg: 'Error debiting student credit atomically', inf: Parameter_error, loc: Function_getFuncionName(), err: true }
	}
}

// Estorno usado quando o debito passou mas a criacao do sale_history falhou. O D1 nao expoe
// transacao aqui, entao o credito volta manualmente para o aluno nao ficar no prejuizo.
async function Function_refundStudentCreditAtomic(Parameter_env: Env, Parameter_studentUuid: Type_tableD1StudentGet['student_uuid']): Type_errorOr<Promise<true>> {
	try {
		const Const_D1Database = Parameter_env?.D1_somenteAlunosAll2
		if (!Const_D1Database) {
			return { typ: 'logical', msg: 'D1 database not configured', inf: { Const_D1Database }, loc: Function_getFuncionName(), err: true }
		}

		const Const_d1Result = await Const_D1Database.prepare(`
			UPDATE
				student
			SET
				credit_student = credit_student + 1
			WHERE
				student_uuid = ?1
		`).bind(Parameter_studentUuid).run()
		if (Const_d1Result.error || !Const_d1Result.success) {
			return { typ: 'logical', msg: 'Error refunding student credit', inf: { Const_d1Result, Parameter_studentUuid }, loc: Function_getFuncionName(), err: true }
		}

		return true
	}

	catch (Parameter_error) {
		return { typ: 'catch', msg: 'Error refunding student credit atomically', inf: Parameter_error, loc: Function_getFuncionName(), err: true }
	}
}


export class Class_PostStudentUsarCredito {
	public static async main(Parameter_request: Request, Parameter_env: Env, Parameter_context: ExecutionContext): Promise<Response> {
		try {
			// \/ Autentica aluno pelo JWT
			const Const_studentAuthenticated = await Function_getStudentAuthenticated(Parameter_request, Parameter_env, true)
			if (Function_isError(Const_studentAuthenticated)) {
				return Function_getResponseError(Const_studentAuthenticated, 451, 'Unauthorized student JWT')
			}
			// /\ Autentica aluno pelo JWT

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

			const Const_body = Const_bodyUnknown as Partial<Type_PostStudentUsarCreditoBody>
			const Const_contentUuid = Function_getTrimmedStringOrUndefined(Const_body.content_uuid)
			if (typeof Const_contentUuid !== 'string') {
				return Function_getResponseError({ typ: 'logical', msg: 'content_uuid is required', inf: { Const_body }, loc: Function_getFuncionName(), err: true }, 454, 'Missing required body fields')
			}
			// /\ Le body e valida entrada obrigatoria

			// \/ Carrega o conteudo e valida se ele pode mesmo ser desbloqueado com credito
			const Const_contentArray = await Function_getD1(Parameter_env, 'content', 1, 1, ['*'], {
				content_uuid: Const_contentUuid
			})
			if (Function_isError(Const_contentArray)) {
				return Function_getResponseError(Const_contentArray, 455, 'Error fetching content to unlock')
			}

			const Const_content = Const_contentArray?.[0]
			if (!Const_content) {
				return Function_getResponseError({ typ: 'logical', msg: 'content_uuid was not found', inf: { Const_contentUuid }, loc: Function_getFuncionName(), err: true }, 456, 'Content not found')
			}

			if (!Const_content.verified_content) {
				return Function_getResponseError({ typ: 'logical', msg: 'Content is not verified yet', inf: { Const_contentUuid }, loc: Function_getFuncionName(), err: true }, 457, 'Content not available')
			}

			// Conteudo gratis ja e liberado para todo mundo, entao gastar credito nele seria queimar o
			// credito do aluno a toa.
			if (Const_content.current_price_content <= 0) {
				return Function_getResponseError({ typ: 'logical', msg: 'Free content does not need credit', inf: { Const_contentUuid, current_price_content: Const_content.current_price_content }, loc: Function_getFuncionName(), err: true }, 458, 'Content is free')
			}

			// Sem arquivo completo o desbloqueio nao entrega nada, so gastaria o credito.
			if (typeof Const_content.full_file_uuid_content !== 'string' || Const_content.full_file_uuid_content.length <= 0) {
				return Function_getResponseError({ typ: 'logical', msg: 'Content has no full file to unlock', inf: { Const_contentUuid }, loc: Function_getFuncionName(), err: true }, 459, 'Content not available')
			}
			// /\ Carrega o conteudo e valida se ele pode mesmo ser desbloqueado com credito

			// \/ Se o aluno ja tem o conteudo, responde sucesso sem debitar nada (idempotente)
			const Const_acquiredContentUuidArray = await Function_getStudentAcquiredContentUuidArray(Parameter_env, Const_studentAuthenticated.student_uuid)
			if (Function_isError(Const_acquiredContentUuidArray)) {
				return Function_getResponseError(Const_acquiredContentUuidArray, 460, 'Error fetching acquired content')
			}

			if (Const_acquiredContentUuidArray.includes(Const_content.content_uuid)) {
				const Const_responseBodyAlreadyAcquired: Type_PostStudentUsarCreditoResponse = {
					contentUuid: Const_content.content_uuid,
					creditRemaining: Const_studentAuthenticated.credit_student,
					alreadyAcquired: true
				}

				return new Response(JSON.stringify(Const_responseBodyAlreadyAcquired), {
					status: 200,
					headers: { 'content-type': 'application/json; charset=utf-8' }
				})
			}
			// /\ Se o aluno ja tem o conteudo, responde sucesso sem debitar nada (idempotente)

			// \/ Debita 1 credito de forma atomica
			const Const_creditDebited = await Function_debitStudentCreditAtomic(Parameter_env, Const_studentAuthenticated.student_uuid)
			if (Function_isError(Const_creditDebited)) {
				return Function_getResponseError(Const_creditDebited, 461, 'Error debiting student credit')
			}

			// Codigo 462 e o unico que o frontend traduz para "seus creditos acabaram".
			if (Const_creditDebited === null) {
				return Function_getResponseError({ typ: 'logical', msg: 'Student has no credit available', inf: { student_uuid: Const_studentAuthenticated.student_uuid, Const_contentUuid }, loc: Function_getFuncionName(), err: true }, 462, 'No credit available')
			}
			// /\ Debita 1 credito de forma atomica

			// \/ Cria o sale_history que efetivamente libera o conteudo
			/* O acesso ao conteudo (biblioteca e servidor de arquivo) e decidido inteiramente por
			   Function_getStudentAcquiredContentUuidArray, que le sale_history com status 'completed'.
			   Gravar aqui e o que faz o conteudo virar "adquirido" sem nenhuma regra de acesso nova.

			   Sobre o dinheiro: carteira do vendedor e metrica do admin calculam valor lendo
			   information_content_sale_history.current_price_content. Como desbloqueio por credito nao
			   gera receita nenhuma, o snapshot vai com current_price_content zerado (o preco real fica
			   preservado em price_original_credit) e paid_to_seller_sale_history ja preenchido. Assim a
			   venda nunca aparece como repasse pendente para o vendedor nem como receita fantasma. */
			const Const_informationContentSaleHistory = JSON.stringify({
				...Function_mapContentGetToObjectStudentContentResponse(Const_content),
				current_price_content: 0,
				price_original_credit: Const_content.current_price_content,
				unlocked_by_credit: true
			})

			const Const_saleHistoryCreated = await Function_postD1(Parameter_env, 'sale_history', {
				sale_history_uuid: crypto.randomUUID(),

				student_uuid_seller_sale_history: Const_content.student_uuid_content,
				student_uuid_buyer_sale_history: Const_studentAuthenticated.student_uuid,
				content_uuid_sale_history: Const_content.content_uuid,

				information_content_sale_history: Const_informationContentSaleHistory,

				status_sale_history: 'completed',

				paid_to_seller_sale_history: new Date().toISOString()
			}, ['sale_history_uuid'])
			if (Function_isError(Const_saleHistoryCreated)) {
				// O credito ja saiu mas o conteudo nao foi liberado: devolve o credito antes de responder.
				const Const_creditRefunded = await Function_refundStudentCreditAtomic(Parameter_env, Const_studentAuthenticated.student_uuid)
				if (Function_isError(Const_creditRefunded)) {
					return Function_getResponseError({ typ: 'logical', msg: 'Error creating sale_history and error refunding credit', inf: { Const_saleHistoryCreated, Const_creditRefunded }, loc: Function_getFuncionName(), err: true }, 463, 'Error unlocking content')
				}

				return Function_getResponseError(Const_saleHistoryCreated, 464, 'Error unlocking content')
			}
			// /\ Cria o sale_history que efetivamente libera o conteudo

			// \/ Tira o conteudo do carrinho para o aluno nao acabar pagando por algo que ja e dele
			/* Falhar aqui nao invalida o desbloqueio, que ja aconteceu. O pior caso e o item continuar
			   no carrinho, e o aluno pode remover na mao. Por isso so registra e segue. */
			const Const_cartPatched = await Function_patchStudentCartAtomic(Parameter_env, Const_studentAuthenticated.student_uuid, Const_content.content_uuid, 'remove')
			if (Function_isError(Const_cartPatched)) {
				console.error('Error removing credit-unlocked content from student cart', Const_cartPatched)
			}
			// /\ Tira o conteudo do carrinho para o aluno nao acabar pagando por algo que ja e dele

			const Const_responseBody: Type_PostStudentUsarCreditoResponse = {
				contentUuid: Const_content.content_uuid,
				creditRemaining: Const_creditDebited.creditRemaining
			}

			return new Response(JSON.stringify(Const_responseBody), {
				status: 200,
				headers: { 'content-type': 'application/json; charset=utf-8' }
			})
		}

		catch (Parameter_error) {
			return Function_getResponseError({ typ: 'catch', msg: 'Unhandled error using student credit', inf: { Parameter_error, Parameter_context, Parameter_request, Parameter_env }, loc: Function_getFuncionName(), err: true }, 499, 'Unhandled endpoint error')
		}
	}
}
